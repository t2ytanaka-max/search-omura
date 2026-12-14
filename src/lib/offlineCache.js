// 端末内ローカルキャッシュ管理ユーティリティ（オフライン／衛星接続再起動時の即時復元用）

export const RETENTION_MS = 72 * 60 * 60 * 1000; // 72時間保持

/**
 * localStorage から JSON データを安全に読み込む
 * @template T
 * @param {string} key 保存キー
 * @param {T} fallback 読み込み失敗・未保存時の既定値
 * @returns {T}
 */
export function loadCachedJson(key, fallback) {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch (e) {
    console.warn(`ローカルキャッシュの読み込みに失敗しました (${key}):`, e);
    return fallback;
  }
}

/**
 * localStorage へ JSON データを安全に保存する
 * @param {string} key 保存キー
 * @param {unknown} value 保存対象データ
 */
export function saveCachedJson(key, value) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.warn(`ローカルキャッシュの保存に失敗しました (${key}):`, e);
  }
}

/**
 * 保持期限（72時間）を超えた報告マーカーを除外する（ST05 危険箇所は無期限で残す）
 * @param {Array} markers マーカー一覧
 * @param {number} [nowMs=Date.now()] 現在時刻（ミリ秒）
 * @returns {Array}
 */
export function pruneExpiredMarkers(markers, nowMs = Date.now()) {
  if (!Array.isArray(markers)) return [];
  return markers.filter((m) => {
    if (!m) return false;
    if (m.statusCode === 'ST05') return true;
    if (!m.timestamp) return true;
    return (nowMs - m.timestamp) <= RETENTION_MS;
  });
}

/**
 * 保持期限（72時間）を超えた足跡ポイントを除外し、有効な軌跡データのみを返す
 * @param {Array} tracks 班ごとの軌跡一覧
 * @param {number} [nowMs=Date.now()] 現在時刻（ミリ秒）
 * @returns {Array}
 */
export function pruneExpiredTracks(tracks, nowMs = Date.now()) {
  if (!Array.isArray(tracks)) return [];
  const result = [];
  tracks.forEach((t) => {
    if (!t) return;
    const validPoints = Array.isArray(t.points)
      ? t.points.filter((p) => p && p.timestamp && (nowMs - p.timestamp) <= RETENTION_MS)
      : [];
    if (validPoints.length > 0 || (t.isActive && t.latestPoint)) {
      result.push({
        ...t,
        points: validPoints
      });
    }
  });
  return result;
}
