import React, { useState, useEffect } from 'react';
import MemberView from './pages/MemberView';
import CompanionView from './pages/CompanionView';
import AdminView from './pages/AdminView';
import GuideView from './pages/GuideView';
import { Shield, Users, BookOpen, UserCheck, Eye, ArrowLeft } from 'lucide-react';
import { playButtonSound } from './lib/audio';
import AppHeader from './components/AppHeader';

import { APP_VERSION } from './config/version';

const getViewModeFromPath = (pathname) => {
  if (pathname === '/admin') return 'admin';
  if (pathname === '/member/leader') return 'member_leader';
  if (pathname === '/member/companion') return 'member_companion';
  if (pathname === '/member') return 'member_select';
  if (pathname === '/guide') return 'guide';
  return 'portal';
};

export default function App() {
  const [viewMode, setViewMode] = useState(() => getViewModeFromPath(window.location.pathname));

  // URL遷移を監視 (ブラウザの「戻る」などに対応)
  useEffect(() => {
    const handleLocationChange = () => {
      setViewMode(getViewModeFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', handleLocationChange);
    return () => window.removeEventListener('popstate', handleLocationChange);
  }, []);

  const selectMode = (mode) => {
    setViewMode(mode);
    let newPath = '/';
    if (mode === 'admin') newPath = '/admin';
    if (mode === 'member_select') newPath = '/member';
    if (mode === 'member_leader') newPath = '/member/leader';
    if (mode === 'member_companion') newPath = '/member/companion';
    if (mode === 'guide') newPath = '/guide';
    window.history.pushState({}, '', newPath);
  };

  // 1. ポータル（起動時選択）画面
  if (viewMode === 'portal') {
    return (
      <div className="flex flex-col h-[100dvh] w-full bg-gray-950 text-white overflow-hidden select-none">
        <AppHeader
          rightContent={
            <button
              type="button"
              onClick={() => {
                playButtonSound('ui');
                selectMode('guide');
              }}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/30 hover:bg-black/45 border border-white/20 text-white text-xs font-black transition-all active:scale-95 cursor-pointer"
            >
              <BookOpen size={14} />
              公式利用者ガイド
            </button>
          }
        />

        <div className="flex-1 flex flex-col items-center justify-between w-full p-5 sm:p-6 overflow-y-auto">
          {/* サブタイトル見出し */}
          <div className="w-full max-w-md text-center pt-1">
            <p className="text-xs font-black text-rescue-500 tracking-widest uppercase">
              山岳捜索サポーター
            </p>
            <p className="text-xs text-gray-400 font-bold mt-1">
              使用する操作画面を選択してください
            </p>
          </div>

          {/* 選択ボタンパネル */}
          <div className="w-full max-w-md space-y-3 my-4">
            <button
              onClick={() => {
                playButtonSound('ui');
                selectMode('member_select');
              }}
              className="w-full py-5 bg-blue-600 hover:bg-blue-700 active:scale-95 transition-all rounded-2xl flex flex-col items-center justify-center gap-2 shadow-lg border-2 border-blue-400"
            >
              <Users size={32} className="text-white" />
              <div className="text-center">
                <span className="text-lg font-black block">活動団員 画面</span>
                <span className="text-[10px] opacity-80 font-bold tracking-wider">リーダー報告操作 ／ 同行者閲覧専用</span>
              </div>
            </button>

            <button
              onClick={() => selectMode('admin')}
              className="w-full py-5 bg-gray-900 hover:bg-gray-800 active:scale-95 transition-all rounded-2xl flex flex-col items-center justify-center gap-2 shadow-lg border-2 border-gray-800"
            >
              <Shield size={32} className="text-rescue-500" />
              <div className="text-center">
                <span className="text-lg font-black block text-gray-100">本部指令 画面</span>
                <span className="text-[10px] opacity-70 font-bold tracking-wider text-gray-400">全体統括・地図モニター・指示送信</span>
              </div>
            </button>
          </div>

          {/* 利用者ガイドへのリンク */}
          <div className="w-full max-w-md pt-3 border-t border-gray-900 text-center">
            <button
              onClick={() => selectMode('guide')}
              className="inline-flex items-center gap-2.5 px-5 py-2.5 bg-gray-900/60 hover:bg-gray-900 active:scale-95 text-sm font-black text-rescue-500 hover:text-rescue-400 rounded-full border border-gray-800 transition-all shadow-md"
            >
              <BookOpen size={15} />
              📖 公式利用者ガイド・技術解説
            </button>
          </div>

          {/* 著作権表示 */}
          <div className="w-full max-w-sm px-4 pt-3 space-y-1 text-gray-300 font-bold select-text text-center">
            <div className="text-[10px]">Copyright&copy;2026 大村市消防団 田中哲也. All rights reserved</div>
            <div className="text-[8px] leading-tight opacity-75">
              本アプリおよび本マニュアルに関する一切の権利（著作権を含む）は、開発者（大村市消防団 田中哲也）に帰属します。無断での複製、転載、再配布を禁じます。
            </div>
            <div className="text-[9px] text-rescue-500 font-mono tracking-widest font-black pt-1">
              ⛰️ 消防団専用救助支援システム {APP_VERSION}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. 活動団員 役割選択画面 (リーダー用 / 同行者閲覧専用)
  if (viewMode === 'member_select') {
    return (
      <div className="flex flex-col h-[100dvh] w-full bg-gray-950 text-white overflow-hidden select-none">
        <AppHeader
          rightContent={
            <button
              type="button"
              onClick={() => {
                playButtonSound('ui');
                selectMode('portal');
              }}
              className="px-2.5 md:px-3 py-1.5 rounded-xl bg-black/30 hover:bg-black/45 border border-white/20 text-white text-xs font-black inline-flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
              title="起動画面へ戻る"
            >
              <ArrowLeft size={15} />
              <span className="hidden md:inline">起動画面へ戻る</span>
            </button>
          }
        />

        <div className="flex-1 flex flex-col items-center justify-between w-full p-5 sm:p-6 overflow-y-auto">
          {/* 見出し */}
          <div className="w-full max-w-md text-center pt-1">
            <p className="text-[11px] font-black text-rescue-500 tracking-wider">
              活動団員モード選択
            </p>
            <h2 className="text-lg sm:text-xl font-black tracking-tight text-white mt-0.5">
              担当役割を選択してください
            </h2>
          </div>

          {/* 役割2択パネル */}
          <div className="w-full max-w-md space-y-4 my-4">
            <button
              type="button"
              onClick={() => {
                playButtonSound('ui');
                selectMode('member_leader');
              }}
              className="w-full py-5 px-4 bg-blue-600 hover:bg-blue-700 active:scale-95 transition-all rounded-2xl flex flex-col items-center justify-center gap-2 shadow-lg border-2 border-blue-400 text-center"
            >
              <UserCheck size={34} className="text-white" />
              <div>
                <span className="text-lg font-black block">捜索班リーダー 画面</span>
                <span className="text-xs font-bold text-blue-100 block mt-0.5">
                  本部への報告・位置送信・伝達操作用
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                playButtonSound('ui');
                selectMode('member_companion');
              }}
              className="w-full py-5 px-4 bg-emerald-700 hover:bg-emerald-800 active:scale-95 transition-all rounded-2xl flex flex-col items-center justify-center gap-2 shadow-lg border-2 border-emerald-400 text-center"
            >
              <Eye size={34} className="text-white" />
              <div>
                <span className="text-lg font-black block">捜索班同行者 画面</span>
                <span className="text-xs font-bold text-emerald-100 block mt-0.5">
                  地図・各班状況・本部指示の確認（閲覧専用）
                </span>
              </div>
            </button>

            <p className="text-[11px] text-gray-400 leading-relaxed bg-gray-900/70 border border-gray-800 rounded-xl p-3 font-medium">
              ※ 同じ班での重複報告や誤送信を防ぐため、報告操作は「捜索班リーダー」の方のみで行い、他の同行者の方は「捜索班同行者（閲覧専用）」をご使用ください。
            </p>
          </div>

          {/* 戻るリンク */}
          <div className="w-full max-w-md text-center pb-2">
            <button
              type="button"
              onClick={() => {
                playButtonSound('ui');
                selectMode('portal');
              }}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-gray-900 hover:bg-gray-800 active:scale-95 text-xs font-black text-gray-300 rounded-full border border-gray-800 transition-all"
            >
              <ArrowLeft size={14} className="text-rescue-500" />
              起動画面へ戻る
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. 捜索班リーダー画面 (役割選択画面に戻るための onGoBack を渡す)
  if (viewMode === 'member_leader') {
    return <MemberView onGoBack={() => selectMode('member_select')} />;
  }

  // 4. 捜索班同行者画面 (閲覧専用・役割選択画面に戻るための onGoBack を渡す)
  if (viewMode === 'member_companion') {
    return <CompanionView onGoBack={() => selectMode('member_select')} />;
  }

  // 3. 本部画面 (ポータルに戻るための setViewMode を渡す)
  if (viewMode === 'admin') {
    return <AdminView onGoBack={() => selectMode('portal')} />;
  }

  // 4. 利用者ガイド画面 (ポータルに戻るための setViewMode を渡す)
  if (viewMode === 'guide') {
    return <GuideView onGoBack={() => selectMode('portal')} />;
  }

  return null;
}
