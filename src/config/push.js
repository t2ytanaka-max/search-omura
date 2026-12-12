// Web Push (VAPID) 公開鍵設定
// ※ 公開鍵はブラウザ側で通知購読登録を行うための公開情報です（秘密鍵はここには絶対に記載しません）
export const VAPID_PUBLIC_KEY =
  (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_VAPID_PUBLIC_KEY) ||
  'BFNLbTsOesV51QXGx3hZZVJw3pQyWtn0SJGHgaHFkQrdknRPsNGQxtgwouhZdLRArz7Sp8thYt6Xc0MfK-AJwkA';
