// 共通音声・振動・ステータス定数ユーティリティ (完全オフライン動作)

export const STATUS_MAP = {
  'ST01': { text: '捜索中', color: 'text-white bg-blue-600 border border-blue-500' },
  'ST02': { text: '異状なし', color: 'text-white bg-emerald-600 border border-emerald-500' },
  'ST03': { text: '要救助者発見', color: 'text-black bg-yellow-400 border border-yellow-500 font-extrabold' },
  'ST04': { text: '救助要請', color: 'text-white bg-red-600 border border-red-500 animate-pulse font-extrabold shadow-[0_0_10px_rgba(239,68,68,0.5)]' },
  'ST05': { text: '危険箇所', color: 'text-white bg-purple-600 border border-purple-500' },
  'ST06': { text: '捜索終了', color: 'text-white bg-gray-600 border border-gray-500' }
};

export const STATUS_NAME_MAP = {
  'ST01': '捜索開始／現在地報告',
  'ST02': '異状なし',
  'ST03': '要救助者を発見',
  'ST04': '救助要請（応援）',
  'ST05': '危険箇所（滑落注意）',
  'ST06': '捜索終了'
};

// AudioContext の初期化およびサスペンド解除
export const unlockAudio = () => {
  try {
    if (typeof window === 'undefined') return;
    if (window.sharedAudioCtx) {
      if (window.sharedAudioCtx.state === 'suspended') {
        window.sharedAudioCtx.resume().catch(() => {});
      }
      return;
    }
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    const ctx = new AudioContext();
    // iOS自動再生制限解除のための無音再生
    const buffer = ctx.createBuffer(1, 1, 22050);
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    window.sharedAudioCtx = ctx;
  } catch (e) {
    console.error("Failed to unlock audio context:", e);
  }
};

// AudioContext を安全に取得してコールバックを実行するヘルパー
const withResumedAudioContext = (callback) => {
  try {
    if (typeof window === 'undefined') return;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return;
    let ctx = window.sharedAudioCtx;
    if (!ctx) {
      ctx = new AudioContext();
      window.sharedAudioCtx = ctx;
    }
    if (ctx.state === 'suspended') {
      ctx.resume().then(() => callback(ctx)).catch(() => {});
    } else {
      callback(ctx);
    }
  } catch (e) {
    console.warn("Audio playback failed:", e);
  }
};

// 単音を鳴らす共通ヘルパー
const playTone = (ctx, freq, startOffset, duration, peakGain, stopOffset) => {
  const now = ctx.currentTime;
  const start = now + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.001, start);
  gain.gain.linearRampToValueAtTime(peakGain, start + 0.005);
  gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + stopOffset);
};

// ボタン押下時の確認プッシュ音
export const playButtonSound = (type = 'action') => {
  withResumedAudioContext((ctx) => {
    if (type === 'action') {
      playTone(ctx, 1320, 0, 0.08, 0.5, 0.085);
    } else {
      playTone(ctx, 1046.5, 0, 0.055, 0.3, 0.06);
    }
  });
};

// 各班からの報告・メッセージ受信時の通知／警報音
export const playReportAlertSound = (statusCode) => {
  const isEmergency = ['ST03', 'ST04', 'ST05'].includes(statusCode);
  withResumedAudioContext((ctx) => {
    if (isEmergency) {
      // 緊急報告（要救助者発見・救助要請・危険箇所）: 高音3連警報音
      playTone(ctx, 1046.5, 0.0, 0.14, 0.8, 0.145);
      playTone(ctx, 1318.5, 0.16, 0.14, 0.8, 0.145);
      playTone(ctx, 1568.0, 0.32, 0.18, 0.8, 0.19);
    } else {
      // 通常報告（捜索開始・異状なし・捜索終了）: 明瞭な2連着信音
      playTone(ctx, 1046.5, 0.0, 0.15, 0.7, 0.155);
      playTone(ctx, 1318.5, 0.15, 0.2, 0.7, 0.21);
    }
  });
};

// 報告受信時のバイブレーション
export const triggerReportVibration = (statusCode) => {
  if (typeof navigator === 'undefined' || !('vibrate' in navigator)) return;
  try {
    const isEmergency = ['ST03', 'ST04', 'ST05'].includes(statusCode);
    if (isEmergency) {
      navigator.vibrate([300, 120, 300, 120, 500]);
    } else {
      navigator.vibrate([150, 100, 150]);
    }
  } catch (e) {
    // 非対応ブラウザでは無視
  }
};
