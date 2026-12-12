// VAPID鍵ペア (P-256) を生成するユーティリティスクリプト
import crypto from 'crypto';

const ecdh = crypto.createECDH('prime256v1');
ecdh.generateKeys();

const rawPublic = ecdh.getPublicKey(); // 65バイト非圧縮 (0x04 + x(32) + y(32))
const rawPrivateUnpadded = ecdh.getPrivateKey();

// 秘密鍵が32バイト未満の場合は先頭ゼロ埋めして確実に32バイトにする
const rawPrivate = Buffer.alloc(32);
rawPrivateUnpadded.copy(rawPrivate, 32 - rawPrivateUnpadded.length);

const publicKey = rawPublic.toString('base64url');
const privateKey = rawPrivate.toString('base64url');

console.log('VAPID_PUBLIC_KEY=' + publicKey);
console.log('VAPID_PRIVATE_KEY=' + privateKey);
