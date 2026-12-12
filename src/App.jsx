import React, { useState, useEffect } from 'react';
import MemberView from './pages/MemberView';
import CompanionView from './pages/CompanionView';
import AdminView from './pages/AdminView';
import GuideView from './pages/GuideView';
import { Shield, Users, BookOpen, UserCheck, Eye, ArrowLeft } from 'lucide-react';
import { playButtonSound } from './lib/audio';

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
      <div className="flex flex-col items-center justify-between h-[100dvh] w-full bg-gray-950 text-white p-6 overflow-hidden select-none py-8">
        
        {/* アプリロゴ (左寄せ横並びで高さを極限まで圧縮) */}
        <div className="w-full max-w-md flex items-center gap-4 px-2">
          <div className="w-16 h-16 rounded-2xl overflow-hidden shadow-xl shadow-rescue-500/30 animate-pulse border-2 border-gray-800 shrink-0">
            <img src="/icon.png" alt="Search大村市消防団" className="w-full h-full object-cover" />
          </div>
          <div className="text-left space-y-0.5">
            <p className="text-xs font-black text-rescue-500 tracking-widest uppercase">
              山岳捜索サポーター
            </p>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white leading-tight">
              Search大村市消防団
            </h1>
          </div>
        </div>

        {/* 選択ボタンパネル (高さをスリム化して縦幅を節約) */}
        <div className="w-full max-w-md space-y-3">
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
              <span className="text-[8px] opacity-60 font-mono tracking-wider">MEMBER VIEW (GPS / REPORT)</span>
            </div>
          </button>

          <button
            onClick={() => selectMode('admin')}
            className="w-full py-5 bg-gray-900 hover:bg-gray-850 active:scale-95 transition-all rounded-2xl flex flex-col items-center justify-center gap-2 shadow-lg border-2 border-gray-800"
          >
            <Shield size={32} className="text-rescue-500" />
            <div className="text-center">
              <span className="text-lg font-black block text-gray-100">本部指令 画面</span>
              <span className="text-[8px] opacity-60 font-mono tracking-wider text-gray-500">ADMIN CONTROL PANEL</span>
            </div>
          </button>
        </div>

        {/* 利用者ガイドへのリンク (隙間を圧縮) */}
        <div className="w-full max-w-md pt-4 border-t border-gray-900 text-center">
          <button
            onClick={() => selectMode('guide')}
            className="inline-flex items-center gap-2.5 px-5 py-2.5 bg-gray-900/60 hover:bg-gray-900 active:scale-95 text-sm font-black text-rescue-500 hover:text-rescue-600 rounded-full border border-gray-800 transition-all shadow-md"
          >
            <BookOpen size={15} />
            📖 公式利用者ガイド・技術解説
          </button>
        </div>

        {/* 著作権表示 (文字色を白っぽいグレーに変更して1画面に完全収容) */}
        <div className="w-full max-w-sm px-4 space-y-1 text-gray-300 font-bold select-text text-center">
          <div className="text-[10px]">Copyright&copy;2026 大村市消防団 田中哲也. All rights reserved</div>
          <div className="text-[8px] leading-tight opacity-75">
            本アプリおよび本マニュアルに関する一切の権利（著作権を含む）は、開発者（大村市消防団 田中哲也）に帰属します。無断での複製、転載、再配布を禁じます。
          </div>
          <div className="text-[9px] text-rescue-500 font-mono tracking-widest font-black pt-1">
            ⛰️ 消防団専用救助支援システム {APP_VERSION}
          </div>
        </div>
      </div>
    );
  }

  // 2. 活動団員 役割選択画面 (リーダー用 / 同行者閲覧専用)
  if (viewMode === 'member_select') {
    return (
      <div className="flex flex-col items-center justify-between h-[100dvh] w-full bg-gray-950 text-white p-6 overflow-hidden select-none py-8">
        {/* ヘッダー */}
        <div className="w-full max-w-md flex items-center gap-3 px-1">
          <button
            type="button"
            onClick={() => {
              playButtonSound('ui');
              selectMode('portal');
            }}
            className="p-2.5 bg-gray-900 hover:bg-gray-800 active:scale-95 rounded-xl border border-gray-800 text-gray-300 hover:text-white transition-all shrink-0"
            title="起動画面へ戻る"
          >
            <ArrowLeft size={18} className="text-rescue-500" />
          </button>
          <div>
            <p className="text-[11px] font-black text-rescue-500 tracking-wider">
              活動団員モード選択
            </p>
            <h1 className="text-lg sm:text-xl font-black tracking-tight text-white">
              担当役割を選択してください
            </h1>
          </div>
        </div>

        {/* 役割2択パネル */}
        <div className="w-full max-w-md space-y-4">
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
        <div className="w-full max-w-md text-center">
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
