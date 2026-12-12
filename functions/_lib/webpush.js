// Cloudflare Pages Functions 用 Web Push (RFC 8292 VAPID JWT + RFC 8291 aes128gcm) 実装
// 外部ライブラリに依存せず Web Crypto API のみで動作します

const textEncoder = new TextEncoder();

export const base64UrlEncode = (bytes) => {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const base64UrlDecode = (str) => {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const padding = '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(normalized + padding);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

const concatUint8Arrays = (arrays) => {
  const totalLength = arrays.reduce((sum, arr) => sum + arr.length, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;
  for (const arr of arrays) {
    result.set(arr, offset);
    offset += arr.length;
  }
  return result;
};

const hmacSha256 = async (keyBytes, dataBytes) => {
  // RFC 2104 に従い、空キーでも安全に使えるよう最小長を確保
  const safeKey = keyBytes.length > 0 ? keyBytes : new Uint8Array(1);
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    safeKey,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, dataBytes);
  return new Uint8Array(sig);
};

// RFC 8292 VAPID Authorization ヘッダー生成 (ES256 JWT)
export const createVapidAuthHeader = async ({ endpoint, subject, publicKey, privateKey }) => {
  const pubBytes = base64UrlDecode(publicKey);
  const privBytes = base64UrlDecode(privateKey);

  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error('Invalid VAPID public key format');
  }
  if (privBytes.length !== 32) {
    throw new Error('Invalid VAPID private key format');
  }

  const x = base64UrlEncode(pubBytes.slice(1, 33));
  const y = base64UrlEncode(pubBytes.slice(33, 65));
  const d = base64UrlEncode(privBytes);

  const signingKey = await crypto.subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x, y, d },
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  );

  const aud = new URL(endpoint).origin;
  const exp = Math.floor(Date.now() / 1000) + 12 * 60 * 60;

  const headerB64 = base64UrlEncode(textEncoder.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const payloadB64 = base64UrlEncode(textEncoder.encode(JSON.stringify({ aud, exp, sub: subject })));
  const signingInput = `${headerB64}.${payloadB64}`;

  const sigBuffer = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    signingKey,
    textEncoder.encode(signingInput)
  );

  const jwt = `${signingInput}.${base64UrlEncode(new Uint8Array(sigBuffer))}`;
  return `vapid t=${jwt}, k=${publicKey}`;
};

// RFC 8291 (aes128gcm) ペイロード暗号化
export const encryptWebPushPayload = async ({ payloadText, userPublicKeyBase64Url, userAuthBase64Url }) => {
  const uaPublic = base64UrlDecode(userPublicKeyBase64Url);
  const authSecret = base64UrlDecode(userAuthBase64Url);

  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error('Invalid subscription p256dh key');
  }
  if (authSecret.length !== 16) {
    throw new Error('Invalid subscription auth secret');
  }

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const ephemeralKeys = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveBits']
  );

  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ephemeralKeys.publicKey));
  const uaCryptoKey = await crypto.subtle.importKey(
    'raw',
    uaPublic,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );

  const ecdhBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: uaCryptoKey },
    ephemeralKeys.privateKey,
    256
  );
  const ecdhSecret = new Uint8Array(ecdhBits);

  // HKDF-Extract & Expand (WebPush IKM)
  const prkKey = await hmacSha256(authSecret, ecdhSecret);
  const keyInfo = concatUint8Arrays([
    textEncoder.encode('WebPush: info\0'),
    uaPublic,
    asPublic
  ]);
  const ikm = await hmacSha256(prkKey, concatUint8Arrays([keyInfo, new Uint8Array([0x01])]));

  // Content Encryption Key & Nonce
  const prk = await hmacSha256(salt, ikm);
  const cekFull = await hmacSha256(
    prk,
    concatUint8Arrays([textEncoder.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([0x01])])
  );
  const cek = cekFull.slice(0, 16);

  const nonceFull = await hmacSha256(
    prk,
    concatUint8Arrays([textEncoder.encode('Content-Encoding: nonce\0'), new Uint8Array([0x01])])
  );
  const nonce = nonceFull.slice(0, 12);

  // パディングデリミタ 0x02 を末尾に付与して AES-128-GCM 暗号化
  const plainBytes = textEncoder.encode(payloadText);
  const paddedPlain = concatUint8Arrays([plainBytes, new Uint8Array([0x02])]);

  const aesKey = await crypto.subtle.importKey(
    'raw',
    cek,
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );

  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, paddedPlain)
  );

  // aes128gcm ヘッダー (salt(16) + rs(4) + idlen(1) + keyid(65))
  const recordSize = new Uint8Array([0x00, 0x00, 0x10, 0x00]); // 4096
  const keyIdLen = new Uint8Array([asPublic.length]);

  return concatUint8Arrays([salt, recordSize, keyIdLen, asPublic, ciphertext]);
};

// Web Push エンドポイントへ暗号化済み通知を送信
export const sendWebPush = async ({ subscription, payload, vapidPublicKey, vapidPrivateKey, vapidSubject }) => {
  const payloadText = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const authorization = await createVapidAuthHeader({
    endpoint: subscription.endpoint,
    subject: vapidSubject,
    publicKey: vapidPublicKey,
    privateKey: vapidPrivateKey
  });

  const body = await encryptWebPushPayload({
    payloadText,
    userPublicKeyBase64Url: subscription.p256dh,
    userAuthBase64Url: subscription.auth
  });

  const response = await fetch(subscription.endpoint, {
    method: 'POST',
    headers: {
      Authorization: authorization,
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high'
    },
    body
  });

  return {
    ok: response.ok,
    status: response.status
  };
};
