// Cloudflare Pages Functions: 完全Webプッシュ通知配信 API (/api/push)
import { sendWebPush } from '../_lib/webpush.js';

const FIREBASE_PROJECT_ID = 'search-omura-fire-corps';
const DEFAULT_VAPID_PUBLIC_KEY =
  'BFNLbTsOesV51QXGx3hZZVJw3pQyWtn0SJGHgaHFkQrdknRPsNGQxtgwouhZdLRArz7Sp8thYt6Xc0MfK-AJwkA';
const DEFAULT_VAPID_SUBJECT = 'mailto:admin@search-omura.example.com';

const jsonResponse = (data, status = 200) => {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    }
  });
};

const clipText = (val, maxLen) => {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen)}…` : trimmed;
};

// Firestore REST API から push_subscriptions 一覧を取得
const fetchPushSubscriptions = async () => {
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents/push_subscriptions`;
  const subscriptions = [];
  let pageToken = '';

  for (let page = 0; page < 5; page++) {
    const url = pageToken
      ? `${baseUrl}?pageSize=200&pageToken=${encodeURIComponent(pageToken)}`
      : `${baseUrl}?pageSize=200`;

    const res = await fetch(url, { method: 'GET' });
    if (!res.ok) {
      throw new Error(`Firestore read failed: ${res.status}`);
    }

    const data = await res.json();
    const docs = Array.isArray(data.documents) ? data.documents : [];
    for (const docItem of docs) {
      const f = docItem.fields || {};
      const endpoint = f.endpoint?.stringValue || '';
      const p256dh = f.p256dh?.stringValue || '';
      const auth = f.auth?.stringValue || '';
      const role = f.role?.stringValue || '';
      const userId = f.userId?.stringValue || '';
      if (endpoint && p256dh && auth) {
        subscriptions.push({
          docName: docItem.name,
          endpoint,
          p256dh,
          auth,
          role,
          userId
        });
      }
    }

    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  return subscriptions;
};

// 失効した購読ドキュメントを Firestore から削除
const deleteSubscriptionDoc = async (docName) => {
  if (!docName) return false;
  try {
    const res = await fetch(`https://firestore.googleapis.com/v1/${docName}`, {
      method: 'DELETE'
    });
    return res.ok;
  } catch (e) {
    return false;
  }
};

// 配信設定確認用 GET エンドポイント (秘密鍵そのものは絶対に返さない)
export const onRequestGet = async ({ env }) => {
  return jsonResponse({
    ok: true,
    configured: Boolean(env && env.VAPID_PRIVATE_KEY)
  });
};

// Webプッシュ配信 POST エンドポイント
export const onRequestPost = async ({ request, env }) => {
  // 同一オリジンからのリクエストのみ許可 (外部からの不正利用防止)
  const originHeader = request.headers.get('Origin');
  if (originHeader) {
    const expectedOrigin = new URL(request.url).origin;
    if (originHeader !== expectedOrigin) {
      return jsonResponse({ ok: false, error: 'forbidden_origin' }, 403);
    }
  }

  const vapidPrivateKey = env?.VAPID_PRIVATE_KEY;
  if (!vapidPrivateKey) {
    return jsonResponse({ ok: false, reason: 'vapid_not_configured' }, 200);
  }

  const vapidPublicKey = env?.VAPID_PUBLIC_KEY || DEFAULT_VAPID_PUBLIC_KEY;
  const vapidSubject = env?.VAPID_SUBJECT || DEFAULT_VAPID_SUBJECT;

  let bodyData;
  try {
    bodyData = await request.json();
  } catch (e) {
    return jsonResponse({ ok: false, error: 'invalid_json' }, 400);
  }

  const type = bodyData?.type;
  if (!['instruction', 'report', 'test'].includes(type)) {
    return jsonResponse({ ok: false, error: 'invalid_type' }, 400);
  }

  const statusCode = typeof bodyData?.statusCode === 'string' ? bodyData.statusCode : '';
  // 10分おきの自動足跡ポイント (ST00) はサイレント仕様のためプッシュ通知を送らない
  if (statusCode === 'ST00') {
    return jsonResponse({ ok: true, skipped: true });
  }

  const title = clipText(bodyData?.title || '🚨 検索・救助通知', 80);
  const body = clipText(bodyData?.body || '新しい通知が届いています。', 200);
  const target = typeof bodyData?.target === 'string' ? bodyData.target : 'all';
  const senderUserId = typeof bodyData?.senderUserId === 'string' ? bodyData.senderUserId : '';
  const targetEndpoint = typeof bodyData?.targetEndpoint === 'string' ? bodyData.targetEndpoint : '';
  const url = typeof bodyData?.url === 'string' && bodyData.url.startsWith('/') ? bodyData.url : '/';
  const tag = clipText(bodyData?.tag || `push-${Date.now()}`, 80);

  let allSubscriptions = [];
  try {
    allSubscriptions = await fetchPushSubscriptions();
  } catch (e) {
    return jsonResponse({ ok: false, error: 'subscription_fetch_failed' }, 500);
  }

  // 配信先ロール・IDでフィルタリングし、同一エンドポイント重複を排除
  const seenEndpoints = new Set();
  const targets = allSubscriptions.filter((sub) => {
    if (seenEndpoints.has(sub.endpoint)) return false;

    let match = false;
    if (type === 'instruction') {
      if (target === 'all') {
        match = sub.role === 'leader' || sub.role === 'companion';
      } else {
        match = sub.role === 'leader' && sub.userId === target;
      }
    } else if (type === 'report') {
      match =
        sub.role === 'admin' ||
        sub.role === 'companion' ||
        (sub.role === 'leader' && sub.userId !== senderUserId);
    } else if (type === 'test') {
      match = Boolean(targetEndpoint) && sub.endpoint === targetEndpoint;
    }

    if (match) {
      seenEndpoints.add(sub.endpoint);
    }
    return match;
  });

  if (targets.length === 0) {
    return jsonResponse({ ok: true, targeted: 0, sent: 0, failed: 0, cleaned: 0 });
  }

  const pushPayload = { title, body, url, tag };
  const sendWebPushWithRetry = async (sub) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await sendWebPush({
          subscription: sub,
          payload: pushPayload,
          vapidPublicKey,
          vapidPrivateKey,
          vapidSubject
        });
        if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429)) {
          return res;
        }
      } catch (e) {
        if (attempt === 1) throw e;
      }
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
    return { ok: false, status: 503 };
  };

  const results = await Promise.allSettled(
    targets.map(async (sub) => {
      const res = await sendWebPushWithRetry(sub);
      return { sub, res };
    })
  );

  let sent = 0;
  let failed = 0;
  const cleanupPromises = [];

  for (const outcome of results) {
    if (outcome.status === 'fulfilled') {
      const { sub, res } = outcome.value;
      if (res.ok) {
        sent++;
      } else {
        failed++;
        // 404 / 410 は端末側で通知許可取消・アプリ削除された失効購読のため自動掃除
        if (res.status === 404 || res.status === 410) {
          cleanupPromises.push(deleteSubscriptionDoc(sub.docName));
        }
      }
    } else {
      failed++;
    }
  }

  let cleaned = 0;
  if (cleanupPromises.length > 0) {
    const cleanResults = await Promise.all(cleanupPromises);
    cleaned = cleanResults.filter(Boolean).length;
  }

  return jsonResponse({
    ok: true,
    targeted: targets.length,
    sent,
    failed,
    cleaned
  });
};
