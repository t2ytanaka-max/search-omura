import React, { useState, useEffect, useRef } from 'react';
import { Users, Send, LayoutDashboard, MessageSquare, RefreshCw, Radio, LogOut, Trash2, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Bell, MapPin } from 'lucide-react';
import OfflineMap from '../components/OfflineMap';
import AppHeader from '../components/AppHeader';
import { loadCachedJson, saveCachedJson, pruneExpiredMarkers, pruneExpiredTracks, clearLocalSearchCaches, clearLocalInstructionCaches } from '../lib/offlineCache';
import { clearMessages } from '../lib/db';
import { collection, query, onSnapshot, orderBy, addDoc, serverTimestamp, getDocs, deleteDoc, doc, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { sendOSNotification, requestNotificationPermission, getNotificationPermission } from '../lib/notification';
import {
  subscribeToWebPush,
  triggerServerPush,
  getNotificationsEnabled,
  setNotificationsEnabled,
  unsubscribeFromWebPush
} from '../lib/pushSubscription';

const STATUS_MAP = {
  'ST01': { text: '捜索中', color: 'text-white bg-blue-600 border border-blue-500' },
  'ST02': { text: '異状なし', color: 'text-white bg-emerald-600 border border-emerald-500' },
  'ST03': { text: '要救助者発見', color: 'text-black bg-yellow-400 border border-yellow-500 font-extrabold' },
  'ST04': { text: '救助要請', color: 'text-white bg-red-600 border border-red-500 animate-pulse font-extrabold shadow-[0_0_10px_rgba(239,68,68,0.5)]' },
  'ST05': { text: '危険箇所', color: 'text-white bg-purple-600 border border-purple-500' },
  'ST06': { text: '捜索終了', color: 'text-white bg-gray-600 border border-gray-500' }
};

const STATUS_NAME_MAP = {
  'ST01': '捜索開始',
  'ST02': '異状なし',
  'ST03': '要救助者を発見',
  'ST04': '救助要請（応援）',
  'ST05': '危険箇所（滑落注意）',
  'ST06': '捜索終了'
};

const ADMIN_LOGS_CACHE_KEY = 'admin_logs_cache';
const ADMIN_TRACKS_CACHE_KEY = 'admin_member_tracks_cache';
const ADMIN_MEMBERS_CACHE_KEY = 'admin_members_info_cache';
const ADMIN_MARKERS_CACHE_KEY = 'admin_report_markers_cache';

export default function AdminView({ onGoBack }) {
  const [logs, setLogs] = useState(() => loadCachedJson(ADMIN_LOGS_CACHE_KEY, []));
  const [memberTracks, setMemberTracks] = useState(() =>
    pruneExpiredTracks(loadCachedJson(ADMIN_TRACKS_CACHE_KEY, []))
  );
  const [membersInfo, setMembersInfo] = useState(() =>
    loadCachedJson(ADMIN_MEMBERS_CACHE_KEY, {})
  );
  const [instructionText, setInstructionText] = useState('');
  const [targetMember, setTargetMember] = useState('all'); // 'all' or userId
  const [statusMessage, setStatusMessage] = useState('');
  const [activeTab, setActiveTab] = useState('map'); // 'map', 'control', 'logs' (mobile responsive tabs)
  const [currentPosition, setCurrentPosition] = useState(null); // 本部端末自身の現在地（地図表示専用・送信なし）
  const [activeMessageAlert, setActiveMessageAlert] = useState(null); // 新着メッセージポップアップ
  const [mapCenterTarget, setMapCenterTarget] = useState(null); // 地図移動ターゲット座標
  const [isLogsMinimized, setIsLogsMinimized] = useState(false); // 受信生ログ履歴の最小化状態
  const [reportMarkers, setReportMarkers] = useState(() =>
    pruneExpiredMarkers(loadCachedJson(ADMIN_MARKERS_CACHE_KEY, []))
  ); // 報告されたマーカー(要救助者発見、危険箇所など)
  const [notifPermission, setNotifPermission] = useState(() => getNotificationPermission());
  const [notificationsEnabled, setNotificationsEnabledState] = useState(() => getNotificationsEnabled());
  const [isTogglingNotif, setIsTogglingNotif] = useState(false);
  const [showClearLogsModal, setShowClearLogsModal] = useState(false); // 受信履歴一括削除2択モーダル
  const [isDesktop, setIsDesktop] = useState(() => (typeof window !== 'undefined' ? window.innerWidth >= 768 : false));
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    try {
      const saved = parseInt(localStorage.getItem('admin_sidebar_width') || '340', 10);
      return (!isNaN(saved) && saved >= 240 && saved <= 800) ? saved : 340;
    } catch (e) {
      return 340;
    }
  });
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isResizing, setIsResizing] = useState(false);
  const sidebarWidthRef = useRef(sidebarWidth);

  const monitorStartTime = useRef(Date.now());
  const isLoadedRef = useRef(false);
  const notifiedLogIdsRef = useRef(new Set());

  const pendingMessageAlertRef = useRef(null);
  const notificationsEnabledRef = useRef(notificationsEnabled);

  useEffect(() => {
    notificationsEnabledRef.current = notificationsEnabled;
  }, [notificationsEnabled]);

  // 画面幅のデスクトップ/モバイル判定を同期
  useEffect(() => {
    const handleWindowResize = () => {
      setIsDesktop(window.innerWidth >= 768);
    };
    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, []);

  // 本部端末自身の現在地を端末内のみでGPS取得（地図上の青い丸表示用・サーバー送信は一切行わない）
  useEffect(() => {
    const isMapVisible = isDesktop || activeTab === 'map';
    if (!isMapVisible) return;
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setCurrentPosition({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude
        });
      },
      (err) => console.warn("Admin GPS watch error:", err),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [isDesktop, activeTab]);

  // PC用：分割バーのマウス／タッチドラッグによるサイドバー幅リサイズ
  useEffect(() => {
    if (!isResizing) return;

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const updateWidthFromClientX = (clientX) => {
      const minWidth = 240;
      const maxWidth = Math.max(280, Math.min(window.innerWidth - 320, Math.floor(window.innerWidth * 0.7)));
      const clamped = Math.min(Math.max(clientX, minWidth), maxWidth);
      sidebarWidthRef.current = clamped;
      setSidebarWidth(clamped);
      setIsSidebarCollapsed(false);
    };

    const handleMouseMove = (e) => {
      updateWidthFromClientX(e.clientX);
    };
    const handleTouchMove = (e) => {
      if (e.touches && e.touches[0]) {
        updateWidthFromClientX(e.touches[0].clientX);
      }
    };
    const finishResize = () => {
      try {
        localStorage.setItem('admin_sidebar_width', String(sidebarWidthRef.current));
      } catch (e) {
        // localStorage失敗は無視
      }
      setIsResizing(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', finishResize);
    window.addEventListener('touchmove', handleTouchMove, { passive: true });
    window.addEventListener('touchend', finishResize);

    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', finishResize);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', finishResize);
    };
  }, [isResizing]);

  useEffect(() => {
    if (!getNotificationsEnabled()) return;
    requestNotificationPermission().then((res) => {
      setNotifPermission(res);
      if (res === 'granted') {
        subscribeToWebPush({ role: 'admin', userId: 'admin' });
      }
    });
  }, []);

  // アプリ内の通知 ON/OFF トグル切り替え
  const handleToggleNotifications = async () => {
    if (isTogglingNotif) return;
    setIsTogglingNotif(true);
    try {
      if (notificationsEnabled) {
        setNotificationsEnabled(false);
        setNotificationsEnabledState(false);
        notificationsEnabledRef.current = false;
        pendingMessageAlertRef.current = null;
        setActiveMessageAlert(null);
        await unsubscribeFromWebPush();
        setStatusMessage('通知をOFFにしました（アプリ未起動時も届きません）');
      } else {
        setNotificationsEnabled(true);
        setNotificationsEnabledState(true);
        notificationsEnabledRef.current = true;
        let perm = getNotificationPermission();
        if (perm === 'default') {
          perm = await requestNotificationPermission();
          setNotifPermission(perm);
        }
        if (perm === 'granted') {
          await subscribeToWebPush({ role: 'admin', userId: 'admin' });
          setStatusMessage('通知をONにしました');
        } else if (perm === 'denied') {
          setStatusMessage('画面内の通知音・ポップアップをONにしました（OS通知は端末設定で許可が必要です）');
        } else {
          setStatusMessage('画面内の通知音・ポップアップをONにしました');
        }
      }
      setTimeout(() => setStatusMessage(''), 4000);
    } finally {
      setIsTogglingNotif(false);
    }
  };

  // 本部画面がスリープ復帰時（画面点灯時）に未確認現場報告があれば即座にチャイム音＋ポップアップ表示
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && notificationsEnabledRef.current && pendingMessageAlertRef.current) {
        setActiveMessageAlert(pendingMessageAlertRef.current);
        pendingMessageAlertRef.current = null;
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  // 音声自動再生の制限解除 (ユーザーの最初のアクション時)
  const unlockAudio = () => {
    try {
      let ctx = window.sharedAudioCtx;
      if (!ctx) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        ctx = new AudioContext();
        window.sharedAudioCtx = ctx;
      }
      if (ctx && ctx.state === 'suspended') {
        ctx.resume();
      }
    } catch (e) {
      console.error("Failed to unlock admin audio:", e);
    }
  };

  // 新着報告時の通知チャイム (iOS無音制限突破・高音クリア着信音)
  const playNotificationSound = () => {
    try {
      unlockAudio();
      let ctx = window.sharedAudioCtx;
      if (!ctx) {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        ctx = new AudioContext();
        window.sharedAudioCtx = ctx;
      }
      
      const playBeep = () => {
        const now = ctx.currentTime;
        // 1音目: 1046.5Hz (C6 / ド)
        const osc1 = ctx.createOscillator();
        const gain1 = ctx.createGain();
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(1046.5, now);
        gain1.gain.setValueAtTime(0.7, now);
        gain1.gain.exponentialRampToValueAtTime(0.01, now + 0.15);
        osc1.connect(gain1);
        gain1.connect(ctx.destination);
        osc1.start(now);
        osc1.stop(now + 0.15);
        
        // 2音目: 1318.5Hz (E6 / ミ) - 高くクッキリ通る着信音
        const osc2 = ctx.createOscillator();
        const gain2 = ctx.createGain();
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(1318.5, now + 0.15);
        gain2.gain.setValueAtTime(0.7, now + 0.15);
        gain2.gain.exponentialRampToValueAtTime(0.01, now + 0.35);
        osc2.connect(gain2);
        gain2.connect(ctx.destination);
        osc2.start(now + 0.15);
        osc2.stop(now + 0.35);
      };

      if (ctx.state === 'suspended') {
        ctx.resume().then(() => playBeep()).catch(() => playBeep());
      } else {
        playBeep();
      }
    } catch (e) {
      console.error("Failed to play notify sound:", e);
    }
  };


  // 新着報告時のスマホバイブレーション
  const triggerVibration = () => {
    if ('vibrate' in navigator) {
      navigator.vibrate([150, 100, 150]); // 短い2連振動
    }
  };


  // UTF-8のバイト数を計算するヘルパー
  const getByteLength = (str) => {
    return new TextEncoder().encode(str).length;
  };

  // 1. Firebaseのログ受信監視 (リアルタイムデコード)
  useEffect(() => {
    const q = query(collection(db, 'search_logs'), orderBy('timestamp', 'asc'));
    const unsubscribe = onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
      const isFromCache = Boolean(snapshot.metadata?.fromCache);
      const hasPendingWrites = Boolean(snapshot.metadata?.hasPendingWrites);

      // 未同期の空キャッシュのみスキップ（ローカル削除直後やサーバー確定時は空を正しく反映）
      if (isFromCache && !hasPendingWrites && snapshot.empty) {
        return;
      }

      // 初回読み込み時に既存IDを記録し、キャッシュ→サーバー更新の2段階発火での誤鳴動を防止
      if (!isLoadedRef.current) {
        snapshot.docs.forEach((docSnap) => {
          notifiedLogIdsRef.current.add(docSnap.id);
        });
      }

      const parsedLogs = [];
      const tracksMap = {};
      const latestMembers = {};

      // 新着変更を検知して通知 (初期読み込み完了後・通知ON設定時かつ起動時刻より新しい場合にトリガー)
      if (isLoadedRef.current && notificationsEnabledRef.current) {
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const docId = change.doc.id;
            if (notifiedLogIdsRef.current.has(docId)) return;
            const data = change.doc.data();
            if (!data.payload) return;
            const parts = data.payload.split(',');
            if (parts.length >= 6) {
              const ts = parseInt(parts[5]);
              const stCode = parts[2] || '';
              // 10分おきの自動足跡ポイント (ST00) は警報音・通知・ポップアップを出さず静かに地図へ点だけ追加する
              if (stCode === 'ST00') return;
              if (ts && ts > monitorStartTime.current) {
                notifiedLogIdsRef.current.add(docId);
                const uId = parts[0] || '';
                const uName = parts[1] || '団員';
                const latNum = parseFloat(parts[3]);
                const lngNum = parseFloat(parts[4]);
                const message = parts[6] || '';
                
                const alertPayload = {
                  id: change.doc.id,
                  userId: uId,
                  userName: uName,
                  statusCode: stCode,
                  statusText: STATUS_NAME_MAP[stCode] || '活動報告',
                  text: message,
                  lat: latNum,
                  lng: lngNum,
                  timestamp: ts || Date.now()
                };

                // 1. iPhone/Androidの画面表示中の通知無音化制限を突破するため画面内効果音を再生
                playNotificationSound();

                // 2. スリープ中・背景用のOS標準通知バナー＋通知音
                sendOSNotification(
                  `🚨 現場報告: ${uName} (${STATUS_NAME_MAP[stCode] || '活動報告'})`,
                  message ? `「${message}」` : `${uName}様より【${STATUS_NAME_MAP[stCode] || '報告'}】が届きました。`,
                  { tag: `report-${change.doc.id}`, data: { id: change.doc.id } }
                );
                setActiveMessageAlert(alertPayload);
                if (document.visibilityState !== 'visible') {
                  pendingMessageAlertRef.current = alertPayload;
                }
                triggerVibration();
              }
            }
          }
        });
      }

      // 1. 全ドキュメントをパースし、ペイロード内の送信時刻昇順に整列する
      snapshot.docs.forEach(doc => {
        const data = doc.data();
        if (!data.payload) return;

        // CSV形式をデコード (例: userId,userName,statusCode,lat,lng,timestamp,messageText)
        const parts = data.payload.split(',');
        if (parts.length < 5) return;

        const [userId, userName, statusCode, latStr, lngStr, tsStr, messageText, markerKindRaw] = parts;
        const lat = parseFloat(latStr);
        const lng = parseFloat(lngStr);
        const serverTs = data.timestamp ? data.timestamp.toDate().getTime() : Date.now();
        const timestamp = parseInt(tsStr) || serverTs;
        const message = messageText || '';
        const markerKind = markerKindRaw || '';

        parsedLogs.push({
          id: doc.id,
          userId,
          userName,
          statusCode,
          lat,
          lng,
          timestamp,
          message,
          markerKind
        });
      });

      parsedLogs.sort((a, b) => a.timestamp - b.timestamp);

      // 2. 各ユーザーの現在セッション開始時刻と初回「開始」ピンを算出
      const SESSION_GAP_MS = 12 * 60 * 60 * 1000;
      const MARKER_RETENTION_MS = 72 * 60 * 60 * 1000;
      const nowMs = Date.now();
      const userSessionStartTimes = {};
      const userHasStartedSession = {};
      const userLastActivityTime = {};

      parsedLogs.forEach(log => {
        if (log.statusCode === 'ST05' || log.statusCode === 'ST00') return;
        const uId = log.userId;

        if (log.statusCode === 'ST06') {
          userSessionStartTimes[uId] = null;
          userHasStartedSession[uId] = false;
          userLastActivityTime[uId] = log.timestamp;
          return;
        }

        const prevTime = userLastActivityTime[uId] || 0;
        const isNewSessionAfterGap = prevTime > 0 && (log.timestamp - prevTime) > SESSION_GAP_MS;
        if (userSessionStartTimes[uId] == null || isNewSessionAfterGap) {
          userSessionStartTimes[uId] = log.timestamp;
          userHasStartedSession[uId] = false;
        }
        userLastActivityTime[uId] = log.timestamp;

        if (log.statusCode === 'ST01') {
          if (log.markerKind === 'START') {
            log.isStartPin = true;
            userHasStartedSession[uId] = true;
          } else if (log.markerKind === 'POINT') {
            log.isStartPin = false;
            userHasStartedSession[uId] = true;
          } else {
            log.isStartPin = !userHasStartedSession[uId];
            userHasStartedSession[uId] = true;
          }
        }
      });

      // 3. ソート済みログから足跡ドット(72時間保持)と最新ステータスを構築
      parsedLogs.forEach(log => {
        const { userId, userName, statusCode, lat, lng, timestamp, message } = log;

        // 10分おき足跡(ST00)と2回目以降の現在地報告(ST01 POINT)の座標を72時間分の丸点として蓄積
        if ((statusCode === 'ST00' || (statusCode === 'ST01' && !log.isStartPin)) && (nowMs - timestamp) <= MARKER_RETENTION_MS) {
          if (!tracksMap[userId]) {
            tracksMap[userId] = {
              userId,
              userName,
              points: []
            };
          }
          if (userName) tracksMap[userId].userName = userName;
          tracksMap[userId].points.push({ lat, lng, timestamp });
        }

        // 危険箇所 (ST05) は地図ピン専用のため団員ステータスから除外
        if (statusCode !== 'ST05' && statusCode !== 'ST00') {
          latestMembers[userId] = {
            userId,
            userName,
            statusCode,
            lat,
            lng,
            lastSync: timestamp,
            message
          };
        } else if (statusCode === 'ST00') {
          // 活動中の班であれば10分おき自動点の最新位置・時刻のみ反映 (ステータスは上書きしない)
          if (latestMembers[userId] && latestMembers[userId].statusCode !== 'ST06') {
            latestMembers[userId].lat = lat;
            latestMembers[userId].lng = lng;
            latestMembers[userId].lastSync = timestamp;
            if (userName) latestMembers[userId].userName = userName;
          }
        }
      });

      // 受信履歴欄には手動報告のみ表示し、10分おきの足跡ポイント(ST00)で履歴が埋まらないようにする
      const nextLogs = [...parsedLogs].filter(l => l.statusCode !== 'ST00').reverse();
      setLogs(nextLogs);

      // 現在アクティブな団員（捜索終了 ST06 しておらず、かつ12時間以内に通信同期がある）を判定
      const activeUserIds = new Set(
        Object.values(latestMembers)
          .filter(m => {
            if (m.statusCode === 'ST06') return false;
            const isTimeout = (nowMs - m.lastSync) > SESSION_GAP_MS;
            if (isTimeout) return false;
            return true;
          })
          .map(m => m.userId)
      );

      // 72時間以内の足跡ドットとアクティブ団員の現在地ラベル情報を統合
      const allTrackUserIds = new Set([...Object.keys(tracksMap), ...activeUserIds]);
      const activeTracks = [];
      allTrackUserIds.forEach(uId => {
        const isActive = activeUserIds.has(uId);
        const info = latestMembers[uId];
        const points = tracksMap[uId]?.points || [];
        const userName = info?.userName || tracksMap[uId]?.userName || '団員';
        const latestPoint = (info && !isNaN(info.lat) && !isNaN(info.lng))
          ? { lat: info.lat, lng: info.lng }
          : (points.length > 0 ? points[points.length - 1] : null);

        if (points.length > 0 || (isActive && latestPoint)) {
          activeTracks.push({
            userId: uId,
            userName,
            isActive,
            latestPoint,
            points
          });
        }
      });

      const activeMarkers = parsedLogs.filter(log => {
        const isReportStatus = ['ST02', 'ST03', 'ST04', 'ST05', 'ST06'].includes(log.statusCode) || (log.statusCode === 'ST01' && log.isStartPin);
        if (!isReportStatus) return false;

        // ST05 (危険箇所・滑落注意) は捜索班全員に共有すべき情報のため無期限で常に表示する
        if (log.statusCode === 'ST05') return true;

        return (nowMs - log.timestamp) <= MARKER_RETENTION_MS;
      });

      // 同一ドキュメントIDの重複ピンを自動で1つに集約 (通信リトライ重複の完全排除・近接ピンの脱落防止)
      const uniqueMarkers = [];
      const seenKeys = new Set();
      activeMarkers.forEach(log => {
        const key = log.id || `${log.userId}-${log.statusCode}-${log.timestamp}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          uniqueMarkers.push(log);
        }
      });

      setReportMarkers(uniqueMarkers);
      setMemberTracks(activeTracks);
      setMembersInfo(latestMembers);

      // オフライン／衛星再起動時に即復元できるよう端末内へキャッシュ保存
      saveCachedJson(ADMIN_LOGS_CACHE_KEY, nextLogs.slice(0, 200));
      saveCachedJson(ADMIN_MARKERS_CACHE_KEY, uniqueMarkers);
      saveCachedJson(ADMIN_TRACKS_CACHE_KEY, activeTracks);
      saveCachedJson(ADMIN_MEMBERS_CACHE_KEY, latestMembers);
      
      // 初回の全読み込み完了を記録
      isLoadedRef.current = true;
    });

    return () => unsubscribe();
  }, []);

  // 報告マーカーの削除処理 (Firestoreからドキュメント削除)
  const handleDeleteMarker = async (markerId) => {
    try {
      await deleteDoc(doc(db, 'search_logs', markerId));
      setStatusMessage("ピンを地図から削除しました。");
      setTimeout(() => setStatusMessage(""), 3000);
    } catch (e) {
      console.error("Failed to delete marker:", e);
      alert("ピンの削除に失敗しました。");
    }
  };

  // 2. 本部指示の送信
  const handleSendInstruction = async (e) => {
    e.preventDefault();
    if (!instructionText.trim()) return;

    setStatusMessage('送信中...');
    try {
      const sentText = instructionText;
      const docRef = await addDoc(collection(db, 'instructions'), {
        text: sentText,
        target: targetMember,
        timestamp: serverTimestamp()
      });
      triggerServerPush({
        type: 'instruction',
        target: targetMember,
        title: '🚨 本部からの緊急指示',
        body: sentText,
        url: '/member',
        tag: `inst-${docRef.id}`
      });
      setInstructionText('');
      setStatusMessage('指示を送信しました（団員の端末で強アラームが作動します）');
      setTimeout(() => setStatusMessage(''), 4000);
    } catch (error) {
      console.error("Failed to send instruction:", error);
      setStatusMessage('送信失敗。ネットワーク環境を確認してください。');
    }
  };

  // 受信履歴・地図ピンの一括削除 (危険箇所ピン保護 / 全完全削除の2パターン対応・オフラインキュー予約対応)
  const executeClearSearchLogs = async (includeDangerPins) => {
    const confirmMsg = includeDangerPins
      ? "【注意】「危険箇所（紫ピン）」も含めて、すべての受信履歴と地図ピンを完全に削除しますか？\nこの操作は取り消せません。"
      : "「危険箇所（紫ピン）」は地図上に残し、それ以外の受信履歴・地図ピンをすべて削除しますか？\nこの操作は取り消せません。";

    if (!window.confirm(confirmMsg)) {
      return;
    }

    setShowClearLogsModal(false);
    setStatusMessage('受信履歴を削除中...');
    const clearedAt = Date.now();
    try {
      // 削除対象IDを Firestore キャッシュ・サーバーおよび現在の画面 state から漏れなく収集
      const targetIds = new Set();
      try {
        const q = query(collection(db, 'search_logs'));
        const querySnapshot = await getDocs(q);
        querySnapshot.forEach((document) => {
          if (includeDangerPins) {
            targetIds.add(document.id);
          } else {
            const data = document.data();
            const payload = data.payload || '';
            const parts = payload.split(',');
            const isDangerPin = parts.length >= 3 && parts[2] === 'ST05';
            if (!isDangerPin) {
              targetIds.add(document.id);
            }
          }
        });
      } catch (fetchErr) {
        console.warn("getDocs during clear fallback to state:", fetchErr);
      }

      logs.forEach((l) => {
        if (l?.id && (includeDangerPins || l.statusCode !== 'ST05')) {
          targetIds.add(l.id);
        }
      });
      reportMarkers.forEach((m) => {
        if (m?.id && (includeDangerPins || m.statusCode !== 'ST05')) {
          targetIds.add(m.id);
        }
      });

      const writePromises = [];
      targetIds.forEach((id) => {
        writePromises.push(deleteDoc(doc(db, 'search_logs', id)));
      });
      // 他端末（オフライン復帰後を含む）へ一括削除の基準時刻を伝える制御シグナルを発行
      writePromises.push(
        setDoc(doc(db, 'system_control', 'search_logs'), {
          clearedAt,
          includeDangerPins: Boolean(includeDangerPins)
        }).catch((sysErr) => {
          console.warn("system_control search_logs write notice:", sysErr);
        })
      );

      // 同一端末内のローカルキャッシュと画面表示を即時クリア
      clearLocalSearchCaches(includeDangerPins, clearedAt);
      if (includeDangerPins) {
        setLogs([]);
        setReportMarkers([]);
      } else {
        setLogs((prev) => prev.filter((l) => l && l.statusCode === 'ST05'));
        setReportMarkers((prev) => prev.filter((m) => m && m.statusCode === 'ST05'));
      }
      setMemberTracks([]);
      setMembersInfo({});

      // オフライン／衛星接続時は4秒で待ち切り、Firestoreのオフライン書き込みキューに委ねる
      const result = await Promise.race([
        Promise.all(writePromises).then(() => 'synced'),
        new Promise((resolve) => setTimeout(() => resolve('offline_queued'), 4000))
      ]);

      if (result === 'offline_queued') {
        setStatusMessage('削除を適用しました（オフライン中のため、電波復帰時にサーバー・他端末へ自動同期されます）');
      } else {
        setStatusMessage(
          includeDangerPins
            ? '危険箇所ピンを含むすべての受信履歴を削除しました'
            : '受信履歴を削除しました (危険箇所ピンは保護されました)'
        );
      }
      setTimeout(() => setStatusMessage(''), 5000);
    } catch (error) {
      console.error("Failed to clear search logs:", error);
      setStatusMessage('受信履歴の削除に失敗しました。');
    }
  };

  // 本部指令履歴の一括削除 (オフライン／衛星キュー予約対応)
  const handleClearInstructions = async () => {
    if (!window.confirm("本当に「すべての本部指令履歴」を削除しますか？\n（現場の全団員端末の指示履歴リストも一括消去されます。この操作は取り消せません）")) {
      return;
    }
    
    setStatusMessage('指令履歴削除中...');
    const clearedAt = Date.now();
    try {
      const writePromises = [];
      try {
        const q = query(collection(db, 'instructions'));
        const querySnapshot = await getDocs(q);
        querySnapshot.forEach((document) => {
          writePromises.push(deleteDoc(doc(db, 'instructions', document.id)));
        });
      } catch (fetchErr) {
        console.warn("instructions getDocs fallback:", fetchErr);
      }

      // 団員・同行者端末への即時一括クリア命令シグナルを発行
      writePromises.push(
        setDoc(doc(db, 'system_control', 'instructions'), {
          clearedAt
        }).catch((sysErr) => {
          console.warn("system_control instructions write notice:", sysErr);
        })
      );

      // 同一端末内の指示履歴キャッシュ（同行者・リーダーIndexedDB）も即時消去
      clearLocalInstructionCaches(clearedAt);
      clearMessages().catch(() => {});

      const result = await Promise.race([
        Promise.all(writePromises).then(() => 'synced'),
        new Promise((resolve) => setTimeout(() => resolve('offline_queued'), 4000))
      ]);

      if (result === 'offline_queued') {
        setStatusMessage('指令履歴の削除を適用しました（電波復帰時に全団員端末へ自動反映されます）');
      } else {
        setStatusMessage('指令履歴をすべて削除しました（全団員端末も連動一括消去）');
      }
      setTimeout(() => setStatusMessage(''), 5000);
    } catch (error) {
      console.error("Failed to clear instructions:", error);
      setStatusMessage('指令履歴の削除に失敗しました。');
    }
  };

  const activeMemberCount = Object.values(membersInfo).filter(
    (m) => m.statusCode !== 'ST06' && (Date.now() - m.lastSync) <= 12 * 60 * 60 * 1000
  ).length;

  return (
    <div 
      onClick={unlockAudio}
      onTouchStart={unlockAudio}
      className="flex flex-col h-[100dvh] w-full bg-gray-950 text-white overflow-hidden relative"
    >
      {/* 統一ヘッダー */}
      <AppHeader
        centerContent={
          <>
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed(false)}
              className={`px-3 py-1.5 rounded-lg text-xs font-black inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                !isSidebarCollapsed
                  ? 'bg-white text-[#1e3a8a] shadow-sm'
                  : 'text-white/85 hover:text-white hover:bg-white/10'
              }`}
            >
              <LayoutDashboard size={14} />
              指令パネル＋地図
              <span className="px-1.5 py-0.5 rounded-full bg-rescue-500 text-white text-[10px] font-black leading-none">
                {activeMemberCount}班
              </span>
            </button>
            <button
              type="button"
              onClick={() => setIsSidebarCollapsed(true)}
              className={`px-3 py-1.5 rounded-lg text-xs font-black inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                isSidebarCollapsed
                  ? 'bg-white text-[#1e3a8a] shadow-sm'
                  : 'text-white/85 hover:text-white hover:bg-white/10'
              }`}
            >
              <MapPin size={14} />
              地図全画面
            </button>
          </>
        }
        rightContent={
          <>
            <button
              type="button"
              disabled={isTogglingNotif}
              onClick={handleToggleNotifications}
              className={`hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black transition-all active:scale-95 cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                notificationsEnabled
                  ? 'bg-white text-[#1e3a8a] hover:bg-blue-50 shadow-sm'
                  : 'bg-black/30 hover:bg-black/45 border border-white/20 text-white/85'
              }`}
            >
              <span>{notificationsEnabled ? '🔔 通知ON（受信中）' : '🔕 通知OFF（停止中）'}</span>
            </button>
            {onGoBack && (
              <button
                type="button"
                onClick={onGoBack}
                className="px-2 md:px-3 py-1.5 rounded-xl bg-black/30 hover:bg-black/45 border border-white/20 text-white text-xs font-black inline-flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                title="選択画面に戻る"
              >
                <LogOut size={15} className="rotate-180" />
                <span className="hidden md:inline">起動画面へ</span>
              </button>
            )}
          </>
        }
        bottomContent={
          <>
            {/* スリープ・ロック時通知許可案内バナー */}
            {notificationsEnabled && notifPermission === 'default' && (
              <div className="w-full bg-yellow-950/95 border-b border-yellow-500/50 p-2 text-center text-xs font-black text-yellow-300 flex items-center justify-center gap-2">
                {notifPermission === 'unsupported' ? (
                  <span>ℹ️ お使いのiPhone(iOS15以前)はiOS仕様によりスリープWeb通知非対応ですが、画面表示中の地図・全報告・着信音機能は100%ご利用いただけます。</span>
                ) : (
                  <>
                    <span>🔔 スリープ中・画面ロック中の通知音を有効にしますか？</span>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await requestNotificationPermission();
                        setNotifPermission(res);
                        if (res === 'granted') {
                          subscribeToWebPush({ role: 'admin', userId: 'admin' });
                        }
                      }}
                      className="px-3 py-1 bg-yellow-400 text-black rounded-lg font-black hover:bg-yellow-300 active:scale-95 transition-all shadow cursor-pointer text-xs shrink-0"
                    >
                      通知を許可する
                    </button>
                  </>
                )}
              </div>
            )}

            {/* モバイル用タブヘッダー (PCでは非表示) */}
            <div className="md:hidden flex items-center bg-gray-900 border-b border-gray-800 px-2 w-full">
              <button
                type="button"
                onClick={() => setActiveTab('map')}
                className={`flex-1 py-3.5 text-sm font-black tracking-wider transition-all border-b-2 ${activeTab === 'map' ? 'text-rescue-500 border-rescue-500 bg-gray-950' : 'text-gray-300 border-transparent'}`}
              >
                地図モニター
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('control')}
                className={`flex-1 py-3.5 text-sm font-black tracking-wider transition-all border-b-2 ${activeTab === 'control' ? 'text-rescue-500 border-rescue-500 bg-gray-950' : 'text-gray-300 border-transparent'}`}
              >
                団員・指示 ({activeMemberCount}名)
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('logs')}
                className={`flex-1 py-3.5 text-sm font-black tracking-wider transition-all border-b-2 ${activeTab === 'logs' ? 'text-rescue-500 border-rescue-500 bg-gray-950' : 'text-gray-300 border-transparent'}`}
              >
                受信履歴
              </button>
              <button
                type="button"
                disabled={isTogglingNotif}
                onClick={handleToggleNotifications}
                title={notificationsEnabled ? '通知をOFFにする' : '通知をONにする'}
                className={`ml-1 px-2.5 py-2 rounded-xl text-xs font-black border transition-all active:scale-95 shrink-0 disabled:opacity-50 ${
                  notificationsEnabled
                    ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/50'
                    : 'bg-gray-800 text-gray-400 border-gray-700'
                }`}
              >
                {notificationsEnabled ? '🔔 ON' : '🔕 OFF'}
              </button>
            </div>
          </>
        }
      />

      {/* メイン分割コンテナ (PCは横並び・リサイズ可能、モバイルはタブ切替) */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0 w-full relative overflow-hidden">

      {/* サイドバー（ステータス＆コントロール） */}
      <aside
        style={isDesktop && !isSidebarCollapsed ? { width: `${sidebarWidth}px` } : undefined}
        className={`${activeTab === 'control' ? 'flex' : 'hidden'} ${isSidebarCollapsed ? 'md:hidden' : 'md:flex'} flex-1 md:flex-none w-full bg-gray-900 border-r border-gray-800 flex-col z-20 shadow-2xl md:h-full overflow-hidden shrink-0`}
      >
        {/* コンパクトなサイドバー見出し */}
        <div className="hidden md:flex items-center gap-2.5 px-4 py-3 border-b border-gray-800 shrink-0">
          <div className="w-8 h-8 bg-rescue-500 rounded-lg flex items-center justify-center shadow-md shadow-rescue-500/20 shrink-0">
            <LayoutDashboard size={16} className="text-white" />
          </div>
          <div>
            <h2 className="text-sm font-black tracking-tight text-white">本部指令パネル</h2>
            <p className="text-[10px] text-rescue-400 font-mono tracking-wider uppercase font-bold">Search Control Center</p>
          </div>
        </div>

        {/* 団員一覧ステータス */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="flex justify-between items-center px-2">
            <h2 className="text-sm font-black text-gray-200 uppercase tracking-widest flex items-center gap-1.5">
              <Users size={14} /> 捜索中の班(分団)
            </h2>
            <span className="bg-rescue-500 text-white text-xs font-black px-3 py-1 rounded-full shadow-md">
              {Object.values(membersInfo).filter(m => m.statusCode !== 'ST06' && (Date.now() - m.lastSync) <= 12 * 60 * 60 * 1000).length}班
            </span>
          </div>

          <div className="space-y-2">
            {Object.values(membersInfo).filter(member => {
              // 1. 「下山開始 (ST06)」を押した団員は除外
              if (member.statusCode === 'ST06') return false;
              // 2. 最終同期から12時間以上経過している団員も非アクティブとして除外
              const isTimeout = (Date.now() - member.lastSync) > 12 * 60 * 60 * 1000;
              if (isTimeout) return false;
              return true;
            }).length === 0 ? (
              <p className="text-center py-8 text-gray-600 text-xs font-bold">捜索中の班(分団)はありません</p>
            ) : (
              Object.values(membersInfo)
                .filter(member => {
                  if (member.statusCode === 'ST06') return false;
                  return (Date.now() - member.lastSync) <= 12 * 60 * 60 * 1000;
                })
                .map(member => {
                  const status = STATUS_MAP[member.statusCode] || { text: '不明', color: 'text-gray-400 bg-gray-500/10' };
                  return (
                    <div key={member.userId} className="bg-gray-950/70 border border-gray-800 p-4 rounded-xl space-y-3 shadow-lg">
                      <div className="flex justify-between items-center border-b-2 border-gray-800 pb-2.5">
                        <p className="text-lg font-black text-white">{member.userName}</p>
                        <span className={`text-sm font-black px-3.5 py-1.5 rounded-xl shadow-md border-2 ${status.color}`}>
                          {status.text}
                        </span>
                      </div>
                      
                      {/* メッセージ表示 */}
                      {member.message && (
                        <div className="bg-orange-950/20 border border-orange-900/50 p-2.5 rounded-lg flex items-start gap-2 text-xs">
                          <MessageSquare size={14} className="text-orange-400 shrink-0 mt-0.5 animate-bounce" />
                          <div>
                            <span className="text-[9px] font-black text-orange-400 block mb-0.5">現場伝達:</span>
                            <p className="text-white font-black leading-relaxed">{member.message}</p>
                          </div>
                        </div>
                      )}
                      
                      {/* 高視認性の位置情報＆時間データ */}
                      <div className="space-y-1.5 font-mono text-xs">
                        <div className="flex justify-between items-center">
                          <span className="text-gray-400 font-bold">緯度経度:</span>
                          <span className="text-yellow-400 font-black tracking-wider text-sm">{member.lat.toFixed(5)}, {member.lng.toFixed(5)}</span>
                        </div>
                        <div className="flex justify-between items-center">
                          <span className="text-gray-400 font-bold">受信時刻:</span>
                          <span className="text-white font-black text-sm">{new Date(member.lastSync).toLocaleTimeString()}</span>
                        </div>
                        <div className="text-[10px] text-gray-500 text-right font-bold mt-1">
                          ID: {member.userId}
                        </div>
                      </div>
                    </div>
                  );
                })
            )}
          </div>
        </div>

        {/* 指令送信フォーム */}
        <div className="p-4 border-t border-gray-800 bg-gray-950/40">
          <h2 className="text-sm font-black text-rescue-500 uppercase tracking-widest mb-3 flex items-center gap-1.5">
            <MessageSquare size={14} /> 指示・警告の送信
          </h2>
          
          <form onSubmit={handleSendInstruction} className="space-y-3">
            <div>
              <label className="text-xs font-black text-gray-200 block mb-1">宛先</label>
              <select 
                value={targetMember}
                onChange={(e) => setTargetMember(e.target.value)}
                className="w-full bg-gray-900 border-2 border-gray-800 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:border-rescue-500 text-white font-black"
              >
                <option value="all">全員 (全体指示)</option>
                {Object.values(membersInfo)
                  .filter(m => {
                    if (m.statusCode === 'ST06') return false;
                    const isTimeout = (Date.now() - m.lastSync) > 12 * 60 * 60 * 1000;
                    if (isTimeout) return false;
                    return true;
                  })
                  .map(m => (
                    <option key={m.userId} value={m.userId}>{m.userName} ({m.userId})</option>
                  ))
                }
              </select>
            </div>

            <div>
              <div className="flex justify-between items-center mb-1">
                <label className="text-xs font-black text-gray-200 block">指示内容 (テキスト)</label>
                <span className={`text-[9px] font-mono font-bold ${Math.floor((90 - getByteLength(instructionText)) / 3) <= 5 ? 'text-red-500 animate-pulse' : 'text-gray-500'}`}>
                  残り {Math.floor((90 - getByteLength(instructionText)) / 3)}文字
                </span>
              </div>
              <textarea
                value={instructionText}
                onChange={(e) => {
                  const val = e.target.value;
                  if (getByteLength(val) <= 90) {
                    setInstructionText(val);
                  }
                }}
                placeholder="その場で待機せよ、等"
                className="w-full h-16 bg-gray-900 border-2 border-gray-800 rounded-lg p-2 text-sm focus:outline-none focus:border-rescue-500 text-white font-black resize-none"
              />
            </div>

            <button
              type="submit"
              className="w-full py-3 bg-rescue-500 hover:bg-rescue-600 active:scale-95 text-white text-sm font-black rounded-lg transition-all flex items-center justify-center gap-1.5 shadow-lg"
            >
              <Send size={14} /> 指令を送信
            </button>
            {statusMessage && (
              <p className="text-xs text-center font-black text-yellow-400">{statusMessage}</p>
            )}
          </form>

          <button
            type="button"
            onClick={handleClearInstructions}
            className="w-full py-2 bg-gray-950 hover:bg-red-950/40 text-gray-400 hover:text-red-400 text-xs font-bold rounded-lg transition-all border border-gray-800 hover:border-red-900/50 flex items-center justify-center gap-1 mt-2.5"
            title="すべての本部送信指令を削除"
          >
            <Trash2 size={12} /> 本部指令履歴を一括削除
          </button>
        </div>

      </aside>

      {/* PC専用：ドラッグ分割ハンドル＆ワンクリック折りたたみボタン */}
      {!isSidebarCollapsed && (
        <div
          onMouseDown={(e) => {
            e.preventDefault();
            setIsResizing(true);
          }}
          onTouchStart={() => setIsResizing(true)}
          title="左右にドラッグして指令画面と地図の幅を調整"
          className={`hidden md:flex flex-col items-center justify-center w-2.5 shrink-0 cursor-col-resize relative z-30 border-r border-gray-800 transition-colors ${
            isResizing ? 'bg-rescue-500' : 'bg-gray-900 hover:bg-rescue-500/70'
          }`}
        >
          <div className="w-1 h-14 rounded-full bg-gray-500 pointer-events-none" />
          <button
            type="button"
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setIsSidebarCollapsed(true);
            }}
            title="指令画面を隠して地図を全画面表示"
            className="absolute -right-5 top-1/2 -translate-y-1/2 w-5 h-12 bg-gray-900/95 hover:bg-rescue-500 text-gray-300 hover:text-white border border-gray-700 border-l-0 rounded-r-lg flex items-center justify-center shadow-lg cursor-pointer transition-colors"
          >
            <ChevronLeft size={14} />
          </button>
        </div>
      )}

      {/* 地図エリア：モバイルでは地図タブ選択時のみ表示 */}
      <main className={`${activeTab === 'map' ? 'block' : 'hidden'} md:block flex-1 min-w-0 relative bg-gray-950 h-full ${isResizing ? 'pointer-events-none' : ''}`}>
        {/* 折りたたみ時の再展開ボタン (PCのみ) */}
        {isSidebarCollapsed && (
          <button
            type="button"
            onClick={() => setIsSidebarCollapsed(false)}
            title="指令画面を再表示"
            className="hidden md:flex items-center gap-1 px-2.5 py-2.5 bg-gray-900/95 hover:bg-rescue-500 text-white text-xs font-black border border-gray-700 border-l-0 rounded-r-xl shadow-2xl absolute left-0 top-1/2 -translate-y-1/2 z-30 cursor-pointer transition-colors"
          >
            <ChevronRight size={15} className="text-rescue-400" />
            <span>指令</span>
          </button>
        )}
        <OfflineMap currentPosition={currentPosition} memberTracks={memberTracks} reportMarkers={reportMarkers} onDeleteMarker={handleDeleteMarker} centerTarget={mapCenterTarget} />
      </main>

      {/* 受信履歴オーバーレイ：モバイルではログタブ選択時にスクロール表示、PCでは右上にコンパクト絶対配置 */}
      <div className={`${activeTab === 'logs' ? 'flex' : 'hidden'} md:flex md:absolute md:top-4 md:right-4 md:w-80 w-full bg-gray-900/95 border-2 border-gray-800 rounded-xl p-3.5 shadow-2xl z-10 overflow-hidden flex-col transition-all duration-300 ${isLogsMinimized ? 'h-[46px] md:h-[46px] max-h-[46px]' : 'max-h-[290px] h-full md:h-auto'}`}>
        <div className="flex justify-between items-center mb-2.5 shrink-0">
          <h2 className="text-sm font-black text-rescue-500 uppercase tracking-widest flex items-center gap-1.5 shrink-0">
            <Radio size={15} className="text-rescue-500 animate-pulse" /> 受信履歴
          </h2>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowClearLogsModal(true)}
              className="p-1.5 bg-red-950/40 text-red-400 hover:text-red-300 rounded border border-red-900/50 hover:bg-red-900/20 transition-all cursor-pointer"
              title="受信履歴・ピンを一括削除"
            >
              <Trash2 size={13} />
            </button>
            <button
              type="button"
              onClick={() => setIsLogsMinimized(!isLogsMinimized)}
              className="p-1.5 bg-gray-800 hover:bg-gray-700 text-gray-400 hover:text-white rounded border border-gray-750 hover:border-gray-600 transition-all cursor-pointer flex items-center justify-center"
              title={isLogsMinimized ? "受信履歴を展開" : "受信履歴を最小化"}
            >
              {isLogsMinimized ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
            </button>
          </div>
        </div>

        <div className={`flex-1 overflow-y-auto space-y-2 pr-1 ${isLogsMinimized ? 'hidden' : 'block'}`}>
          {logs.slice(0, 50).map((log) => {
            const status = STATUS_MAP[log.statusCode] || { text: log.statusCode || '報告', color: 'text-gray-300 bg-gray-800 border-gray-700' };
            return (
              <div key={log.id} className="p-2.5 bg-gray-950/90 rounded-lg border border-gray-800 space-y-1.5 shadow-md select-text">
                {/* 誰から & いつ */}
                <div className="flex justify-between items-center border-b border-gray-800/80 pb-1">
                  <span className="text-xs sm:text-sm font-black text-white">{log.userName} <span className="text-[11px] text-gray-400 font-mono">({log.userId})</span></span>
                  <span className="text-xs font-mono text-gray-300 font-black">{new Date(log.timestamp).toLocaleTimeString()}</span>
                </div>
                
                {/* 何の報告か (ステータスバッジ) & 座標 */}
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-xs font-black px-2.5 py-1 rounded border shadow-sm ${status.color}`}>
                    {status.text}
                  </span>
                  <span className="text-xs font-mono font-black text-yellow-400 tracking-tight">
                    {log.lat.toFixed(5)}, {log.lng.toFixed(5)}
                  </span>
                </div>

                {/* 伝達事項メッセージがある場合 */}
                {log.message && (
                  <div className="bg-orange-950/40 border border-orange-900/60 p-2 rounded text-xs font-bold">
                    <span className="text-[10px] font-black text-orange-400 block mb-0.5">伝達事項:</span>
                    <p className="text-white font-extrabold leading-relaxed">{log.message}</p>
                  </div>
                )}
              </div>
            );
          })}
          {logs.length === 0 && (
            <p className="text-center text-gray-400 py-6 text-xs font-black">受信履歴なし</p>
          )}
        </div>
      </div>

      </div>

      {/* 現場からの伝達事項・緊急報告ポップアップモーダル */}
      {activeMessageAlert && (() => {
        const badgeStyle = {
          'ST01': 'bg-blue-600 text-white border-blue-500',
          'ST02': 'bg-emerald-600 text-white border-emerald-500',
          'ST03': 'bg-yellow-400 text-black border-yellow-500 font-black',
          'ST04': 'bg-red-600 text-white border-red-500 animate-pulse',
          'ST05': 'bg-purple-600 text-white border-purple-500',
          'ST06': 'bg-gray-600 text-white border-gray-500'
        }[activeMessageAlert.statusCode] || 'bg-gray-800 text-white border-gray-700';

        return (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
            <div className="w-full max-w-md bg-gray-900 border-4 border-rescue-500 rounded-3xl p-6 shadow-[0_0_50px_rgba(249,115,22,0.4)] space-y-4 text-white">
              {/* モーダルヘッダー */}
              <div className="flex items-center gap-3 border-b border-gray-800 pb-3">
                <div className="w-12 h-12 rounded-2xl bg-rescue-500/20 border border-rescue-500 flex items-center justify-center shrink-0">
                  <Bell size={26} className="text-rescue-400 animate-bounce" />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-xs font-black text-rescue-400 uppercase tracking-wider">
                    現場からの伝達事項・緊急報告
                  </h3>
                  <p className="text-sm font-bold text-gray-300 truncate mt-0.5">
                    送信者：<span className="text-white text-base font-black">{activeMessageAlert.userName}</span> <span className="text-xs text-gray-400 font-mono">({activeMessageAlert.userId})</span>
                  </p>
                </div>
              </div>

              {/* メッセージ本文およびステータスバッジ */}
              <div className="bg-gray-950 p-4 rounded-2xl border border-gray-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-xs sm:text-sm font-black px-3 py-1 rounded-lg border shadow-sm ${badgeStyle}`}>
                    {activeMessageAlert.statusText}
                  </span>
                  <span className="font-mono text-xs font-bold text-gray-400">
                    {new Date(activeMessageAlert.timestamp).toLocaleTimeString()}
                  </span>
                </div>

                {activeMessageAlert.text ? (
                  <p className="text-lg sm:text-xl font-black text-yellow-300 leading-snug break-all pt-1">
                    「{activeMessageAlert.text}」
                  </p>
                ) : (
                  <p className="text-sm font-bold text-gray-400 italic pt-1">
                    （伝達テキストなし・{activeMessageAlert.statusText}の報告）
                  </p>
                )}
              </div>

              {/* ボタンエリア */}
              <div className="flex items-center gap-2 pt-2">
                {!isNaN(activeMessageAlert.lat) && !isNaN(activeMessageAlert.lng) && (
                  <button
                    type="button"
                    onClick={() => {
                      setMapCenterTarget({
                        lat: activeMessageAlert.lat,
                        lng: activeMessageAlert.lng,
                        zoom: 16,
                        time: Date.now()
                      });
                      setActiveTab('map');
                      setActiveMessageAlert(null);
                    }}
                    className="flex-1 py-3 bg-gray-800 hover:bg-gray-700 active:scale-95 text-white text-xs sm:text-sm font-black rounded-xl transition-all flex items-center justify-center gap-1.5 border border-gray-700 cursor-pointer shadow"
                  >
                    <MapPin size={16} className="text-rescue-400 shrink-0" /> 地図で位置を確認
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveMessageAlert(null)}
                  className="flex-1 py-3 bg-rescue-500 hover:bg-rescue-600 active:scale-95 text-white text-xs sm:text-sm font-black rounded-xl transition-all shadow-lg text-center cursor-pointer"
                >
                  確認（閉じる）
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 受信履歴・地図ピン一括削除 2択モーダル */}
      {showClearLogsModal && (
        <div className="fixed inset-0 z-[9995] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="w-full max-w-md bg-gray-900 border-2 border-red-500/60 rounded-3xl p-6 shadow-2xl space-y-4 text-white">
            <div className="flex items-center gap-3 border-b border-gray-800 pb-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/20 border border-red-500/40 flex items-center justify-center shrink-0">
                <Trash2 size={20} className="text-red-400" />
              </div>
              <div>
                <h3 className="text-base font-black text-white">受信履歴・地図ピンの一括削除</h3>
                <p className="text-xs text-gray-400 font-bold">削除する範囲を選択してください</p>
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => executeClearSearchLogs(false)}
                className="w-full py-3.5 px-4 bg-purple-950/60 hover:bg-purple-900/70 active:scale-95 border border-purple-500/50 rounded-xl text-left transition-all cursor-pointer"
              >
                <span className="text-sm font-black text-purple-200 block">
                  危険箇所ピンを残して削除（通常）
                </span>
                <span className="text-[11px] text-purple-300/80 font-medium block mt-0.5">
                  「危険箇所（紫）」以外の報告ピンと履歴を削除します。
                </span>
              </button>

              <button
                type="button"
                onClick={() => executeClearSearchLogs(true)}
                className="w-full py-3.5 px-4 bg-red-950/70 hover:bg-red-900/80 active:scale-95 border border-red-500/60 rounded-xl text-left transition-all cursor-pointer"
              >
                <span className="text-sm font-black text-red-200 block">
                  危険箇所も含めすべて完全削除（初期化）
                </span>
                <span className="text-[11px] text-red-300/80 font-medium block mt-0.5">
                  危険箇所（紫）を含む地図上の全ピンと受信履歴を消去します。
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowClearLogsModal(false)}
              className="w-full py-3 bg-gray-800 hover:bg-gray-700 active:scale-95 text-gray-200 text-sm font-black rounded-xl transition-all cursor-pointer"
            >
              キャンセル
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
