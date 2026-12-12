import React from 'react';
import { Bell, MapPin } from 'lucide-react';
import { STATUS_NAME_MAP } from '../lib/audio';

const BADGE_STYLE_MAP = {
  'ST01': 'bg-blue-600 text-white border-blue-500',
  'ST02': 'bg-emerald-600 text-white border-emerald-500',
  'ST03': 'bg-yellow-400 text-black border-yellow-500 font-black',
  'ST04': 'bg-red-600 text-white border-red-500 animate-pulse',
  'ST05': 'bg-purple-600 text-white border-purple-500',
  'ST06': 'bg-gray-600 text-white border-gray-500'
};

// 他班・自班リーダーからの活動報告／メッセージを受信した際のポップアップモーダル
export default function ReportAlertModal({ alert, onClose, onLocate }) {
  if (!alert) return null;

  const badgeStyle = BADGE_STYLE_MAP[alert.statusCode] || 'bg-gray-800 text-white border-gray-700';
  const statusLabel = alert.statusText || STATUS_NAME_MAP[alert.statusCode] || '活動報告';
  const hasValidCoord = typeof alert.lat === 'number' && typeof alert.lng === 'number' && !isNaN(alert.lat) && !isNaN(alert.lng);

  return (
    <div className="fixed inset-0 z-[9990] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-md bg-gray-900 border-4 border-rescue-500 rounded-3xl p-6 shadow-[0_0_50px_rgba(249,115,22,0.4)] space-y-4 text-white">
        {/* モーダルヘッダー */}
        <div className="flex items-center gap-3 border-b border-gray-800 pb-3">
          <div className="w-12 h-12 rounded-2xl bg-rescue-500/20 border border-rescue-500 flex items-center justify-center shrink-0">
            <Bell size={26} className="text-rescue-400 animate-bounce" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-xs font-black text-rescue-400 uppercase tracking-wider">
              現場からの活動報告・メッセージ
            </h3>
            <p className="text-sm font-bold text-gray-300 truncate mt-0.5">
              送信者：<span className="text-white text-base font-black">{alert.userName}</span>{' '}
              <span className="text-xs text-gray-400 font-mono">({alert.userId})</span>
            </p>
          </div>
        </div>

        {/* メッセージ本文およびステータスバッジ */}
        <div className="bg-gray-950 p-4 rounded-2xl border border-gray-800 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className={`text-xs sm:text-sm font-black px-3 py-1 rounded-lg border shadow-sm ${badgeStyle}`}>
              {statusLabel}
            </span>
            <span className="font-mono text-xs font-bold text-gray-400">
              {new Date(alert.timestamp).toLocaleTimeString()}
            </span>
          </div>

          {alert.text ? (
            <p className="text-lg sm:text-xl font-black text-yellow-300 leading-snug break-all pt-1">
              「{alert.text}」
            </p>
          ) : (
            <p className="text-sm font-bold text-gray-400 italic pt-1">
              （伝達テキストなし・{statusLabel}の報告）
            </p>
          )}
        </div>

        {/* 操作ボタンエリア */}
        <div className="flex items-center gap-2 pt-2">
          {hasValidCoord && onLocate && (
            <button
              type="button"
              onClick={() => onLocate(alert)}
              className="flex-1 py-3 bg-gray-800 hover:bg-gray-700 active:scale-95 text-white text-xs sm:text-sm font-black rounded-xl transition-all flex items-center justify-center gap-1.5 border border-gray-700 cursor-pointer shadow"
            >
              <MapPin size={16} className="text-rescue-400 shrink-0" /> 地図で位置を確認
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 bg-rescue-500 hover:bg-rescue-600 active:scale-95 text-white text-xs sm:text-sm font-black rounded-xl transition-all shadow-lg text-center cursor-pointer"
          >
            確認（閉じる）
          </button>
        </div>
      </div>
    </div>
  );
}
