// 端末の Web Push 購読登録（Firestore保存）およびサーバープッシュ送信トリガー
import { doc, setDoc } from 'firebase/firestore';
import { db } from './firebase';
import { VAPID_PUBLIC_KEY } from '../config/push';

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

    return sub;
  } catch (e) {
    console.warn("Web Push subscription skipped/failed:", e);
    return null;
  }
};

// サーバー関数 (/api/push) を呼び出してアプリ未起動・スリープ中の端末へプッシュ通知を送信
export const triggerServerPush = async (payload) => {
  try {
    if (typeof fetch !== 'function') return;
    await fetch('/api/push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(payload)
    });
  } catch (e) {
    // 圏外やローカル開発環境ではエラーを出さずに安全にスキップ
  }
};
