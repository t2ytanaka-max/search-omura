import React, { useState, useEffect } from 'react';

/**
 * 大村市消防団4アプリ統一規格の共通ヘッダーコンポーネント（Search 大村市消防団：深い情報ブルー系）
 * @param {object} props
 * @param {React.ReactNode} [props.centerContent] PC表示時に1段目中央へ配置するナビタブ等
 * @param {React.ReactNode} [props.rightContent] 1段目右側へ配置するアクションボタン群
 * @param {React.ReactNode} [props.bottomContent] 2段目へ配置するスマホ用ステータス帯・バナー・入力欄等
 * @param {'online'|'satellite'|'offline'|null} [props.networkStatusOverride] 通信状態の明示上書き（衛星接続中など）
 */
export default function AppHeader({
  centerContent = null,
  rightContent = null,
  bottomContent = null,
  networkStatusOverride = null
}) {
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // ブラウザのオンライン／オフライン状態変化をリアルタイムで監視
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // 表示する最終的な通信状態を決定（衛星接続中の場合は優先表示）
  const effectiveStatus =
    networkStatusOverride === 'satellite'
      ? 'satellite'
      : networkStatusOverride === 'offline' || (networkStatusOverride == null && !isOnline)
        ? 'offline'
        : 'online';

  const statusLabel =
    effectiveStatus === 'satellite'
      ? '衛星接続中'
      : effectiveStatus === 'offline'
        ? 'オフライン'
        : 'オンライン';

  const dotClass =
    effectiveStatus === 'offline'
      ? 'w-2 h-2 rounded-full bg-amber-400'
      : 'w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.8)]';

  return (
    <header className="sticky top-0 z-[100] shadow-md shrink-0">
      <div className="relative">
        {/* 1段目ブランド帯（Search 大村市消防団：深い情報ブルー系） */}
        <div className="bg-gradient-to-r from-[#1d4ed8] to-[#1e3a8a] border-b border-white/15 px-3 md:px-5 py-2.5 flex items-center justify-between gap-2">
          {/* 左側ブロック：アイコン・アプリ名・通信状態ピル */}
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src="/icon.png"
              alt="Search 大村市消防団"
              className="w-9 h-9 rounded-xl object-cover shadow-md border border-white/25 shrink-0 bg-white"
            />
            <h1 className="text-base sm:text-lg font-black text-white tracking-tight leading-none whitespace-nowrap">
              Search 大村市消防団
            </h1>
            <div
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/35 border border-white/15 text-[11px] font-bold text-white whitespace-nowrap shrink-0"
              title="通信状態"
            >
              <span className={dotClass} />
              <span>{statusLabel}</span>
            </div>
          </div>

          {/* 中央スロット（PC表示時のナビタブ等） */}
          {centerContent && (
            <div className="hidden md:flex items-center bg-black/25 p-1 rounded-xl border border-white/15 shrink-0">
              {centerContent}
            </div>
          )}

          {/* 右側スロット（アクションボタン等） */}
          {rightContent && (
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {rightContent}
            </div>
          )}
        </div>

        {/* 2段目スロット（スマホ向け補助バー・通知バナー・入力欄・タブ等） */}
        {bottomContent}
      </div>
    </header>
  );
}
