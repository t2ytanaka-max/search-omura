// 端末の Web Push 購読登録（Firestore保存）およびサーバープッシュ送信トリガー
import { doc, setDoc, deleteDoc } from 'firebase/firestore';
import { db } from './firebase';
import { VAPID_PUBLIC_KEY } from '../config/push';

const NOTIF_ENABLED_KEY = 'search_notifications_enabled';
const SUB_DOC_ID_KEY = 'search_push_sub_doc_id';

// 端末ごとの通知 ON/OFF 設定を取得 (デフォルトは ON)
export const getNotificationsEnabled = () => {
  try {
    if (typeof localStorage === 'undefined') return true;
    return localStorage.getItem(NOTIF_ENABLED_KEY) !== 'false';
  } catch (e) {
    return true;
  }
};

// 端末ごとの通知 ON/OFF 設定を保存
export const setNotificationsEnabled = (enabled) => {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(NOTIF_ENABLED_KEY, enabled ? 'true' : 'false');
  } catch (e) {
    // 無視
  }
};

const urlBase64ToUint8Array = (base64String) => {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
};

const arrayBufferToBase64Url = (buffer) => {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

// endpoint ごとに一意かつ安全な Firestore ドキュメントIDを生成
const makeSubscriptionDocId = async (endpoint) => {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const encoded = new TextEncoder().encode(endpoint);
      const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
      const hex = Array.from(new Uint8Array(hashBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return `sub-${hex.slice(0, 40)}`;
    }
  } catch (e) {
    // フォールバックへ
  }
  let hash = 0;
  for (let i = 0; i < endpoint.length; i++) {
    hash = ((hash << 5) - hash + endpoint.charCodeAt(i)) | 0;
  }
  return `sub-${Math.abs(hash)}-${endpoint.length}`;
};

// Web Push の購読登録または最新化を行い Firestore へ保存
export const subscribeToWebPush = async ({ role, userId }) => {
  try {
    if (!getNotificationsEnabled()) {
      return null;
    }

    if (
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      !('PushManager' in window) ||
      !('Notification' in window)
    ) {
      return null;
    }

    if (Notification.permission !== 'granted') {
      return null;
    }

    const reg = await navigator.serviceWorker.ready;
    if (!reg || !reg.pushManager) return null;

    const appServerKey = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
    let sub = await reg.pushManager.getSubscription();

    // VAPID 公開鍵が変わっている場合は旧購読を解除して再登録する
    if (sub && sub.options && sub.options.applicationServerKey) {
      const existingKeyB64 = arrayBufferToBase64Url(sub.options.applicationServerKey);
      if (existingKeyB64 !== VAPID_PUBLIC_KEY) {
        try {
          await sub.unsubscribe();
        } catch (unsubErr) {
          // 解除失敗時はそのまま続行
        }
        sub = null;
      }
    }

    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey
      });
    }

    const p256dhBuf = sub.getKey('p256dh');
    const authBuf = sub.getKey('auth');
    if (!p256dhBuf || !authBuf) return null;

    const docId = await makeSubscriptionDocId(sub.endpoint);
    await setDoc(doc(db, 'push_subscriptions', docId), {
      endpoint: sub.endpoint,
      p256dh: arrayBufferToBase64Url(p256dhBuf),
      auth: arrayBufferToBase64Url(authBuf),
      role: role || 'companion',
      userId: userId || role || 'companion',
      updatedAt: Date.now()
    });

    try {
      localStorage.setItem(SUB_DOC_ID_KEY, docId);
    } catch (e) {
      // 無視
    }

    return sub;
  } catch (e) {
    console.warn("Web Push subscription skipped/failed:", e);
    return null;
  }
};

// Web Push の購読を解除し Firestore の購読情報も削除する (通知OFF時)
export const unsubscribeFromWebPush = async () => {
  try {
    let savedDocId = null;
    try {
      if (typeof localStorage !== 'undefined') {
        savedDocId = localStorage.getItem(SUB_DOC_ID_KEY);
      }
    } catch (e) {
      // 無視
    }

    let endpointDocId = null;
    if (
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window
    ) {
      const reg = await navigator.serviceWorker.ready;
      if (reg && reg.pushManager) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          endpointDocId = await makeSubscriptionDocId(sub.endpoint);
          try {
            await deleteDoc(doc(db, 'push_subscriptions', endpointDocId));
          } catch (delErr) {
            console.warn("Failed to delete push subscription doc:", delErr);
          }
          try {
            await sub.unsubscribe();
          } catch (unsubErr) {
            console.warn("Failed to unsubscribe push manager:", unsubErr);
          }
        }
      }
    }

    if (savedDocId && savedDocId !== endpointDocId) {
      try {
        await deleteDoc(doc(db, 'push_subscriptions', savedDocId));
      } catch (delErr) {
        console.warn("Failed to delete saved push subscription doc:", delErr);
      }
    }

    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(SUB_DOC_ID_KEY);
      }
    } catch (e) {
      // 無視
    }
    return true;
  } catch (e) {
    console.warn("Web Push unsubscribe failed:", e);
    return false;
  }
};

// 指定時間待機しつつ、端末がオンライン復帰した場合は即座に待機を切り上げるヘルパー
const waitWithOnlineWakeup = (ms) => {
  return new Promise((resolve) => {
    let timerId = null;
    const done = () => {
      if (timerId) {
        clearTimeout(timerId);
        timerId = null;
      }
      if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
        window.removeEventListener('online', onOnline);
      }
      resolve();
    };
    const onOnline = () => done();

    timerId = setTimeout(done, ms);
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('online', onOnline, { once: true });
    }
  });
};

// サーバー関数 (/api/push) を呼び出してアプリ未起動・スリープ中の端末へプッシュ通知を送信
// 衛星通信や山岳電波の瞬断に備え、一時エラー・タイムアウト時は指数バックオフで自動再送信する
export const triggerServerPush = async (payload, options = {}) => {
  if (typeof fetch !== 'function') return false;

  const maxRetries = typeof options.maxRetries === 'number' ? options.maxRetries : 3;
  const retryDelays = Array.isArray(options.retryDelays) ? options.retryDelays : [3000, 6000, 12000];
  const timeoutMs = typeof options.timeoutMs === 'number' ? options.timeoutMs : 8000;
  const serializedBody = JSON.stringify(payload);

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let timerId = null;
    try {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      if (controller) {
        timerId = setTimeout(() => controller.abort(), timeoutMs);
      }

      const res = await fetch('/api/push', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: serializedBody,
        ...(controller ? { signal: controller.signal } : {})
      });

      if (timerId) clearTimeout(timerId);

      if (res.ok) {
        return true;
      }

      // 400番台(408・429以外)は再試行しても成功しないため即終了
      if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
        return false;
      }
    } catch (e) {
      if (timerId) clearTimeout(timerId);
      // ネットワークエラーやタイムアウト時は再試行へ進む
    }

    if (attempt < maxRetries) {
      const waitMs = retryDelays[attempt] ?? retryDelays[retryDelays.length - 1] ?? 3000;
      await waitWithOnlineWakeup(waitMs);
    }
  }

  return false;
};
