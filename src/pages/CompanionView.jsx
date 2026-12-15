import React, { useState, useEffect, useRef } from 'react';
import {
  MapPin,
  Users,
  Mail,
  LogOut,
  Eye,
  MessageSquare,
  Radio,
  Compass
} from 'lucide-react';
import { collection, query, onSnapshot, orderBy, limit, doc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import OfflineMap from '../components/OfflineMap';
import NotificationManager from '../components/NotificationManager';
import ReportAlertModal from '../components/ReportAlertModal';
import AppHeader from '../components/AppHeader';
import { loadCachedJson, saveCachedJson, pruneExpiredMarkers, pruneExpiredTracks } from '../lib/offlineCache';
import {
  STATUS_MAP,
  STATUS_NAME_MAP,
  unlockAudio,
  playButtonSound,
  playReportAlertSound,
  triggerReportVibration
} from '../lib/audio';
import {
  requestNotificationPermission,
  getNotificationPermission,
  sendOSNotification,
  warmupServiceWorker
} from '../lib/notification';
import {
  subscribeToWebPush,
  getNotificationsEnabled,
  setNotificationsEnabled,
  unsubscribeFromWebPush
} from '../lib/pushSubscription';

const READ_STORAGE_KEY = 'companion_read_instruction_ids';
const COMPANION_TRACKS_CACHE_KEY = 'companion_member_tracks_cache';
const COMPANION_MARKERS_CACHE_KEY = 'companion_report_markers_cache';
const COMPANION_MEMBERS_CACHE_KEY = 'companion_members_info_cache';
const COMPANION_LOGS_CACHE_KEY = 'companion_recent_logs_cache';
const COMPANION_INST_CACHE_KEY = 'companion_instructions_cache';

// 捜索班同行者用の閲覧専用画面（送信・削除機能を持たない安全な状況確認画面）
export default function CompanionView({ onGoBack }) {
  const [activeTab, setActiveTab] = useState('map'); // 'map' | 'status' | 'instructions'
  const [currentPosition, setCurrentPosition] = useState(null);
  const [memberTracks, setMemberTracks] = useState(() =>
    pruneExpiredTracks(loadCachedJson(COMPANION_TRACKS_CACHE_KEY, []))
  );
  const [reportMarkers, setReportMarkers] = useState(() =>
    pruneExpiredMarkers(loadCachedJson(COMPANION_MARKERS_CACHE_KEY, []))
  );
  const [membersInfo, setMembersInfo] = useState(() =>
    loadCachedJson(COMPANION_MEMBERS_CACHE_KEY, {})
  );
  const [recentLogs, setRecentLogs] = useState(() =>
    loadCachedJson(COMPANION_LOGS_CACHE_KEY, [])
  );
  const [instructionsList, setInstructionsList] = useState(() =>
    loadCachedJson(COMPANION_INST_CACHE_KEY, [])
  );
  const [readInstructionIds, setReadInstructionIds] = useState(() => {
    try {
      const saved = localStorage.getItem(READ_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch (e) {
      return [];
    }
  });

  const [activeInstructionAlert, setActiveInstructionAlert] = useState(null);
  const [activeReportAlert, setActiveReportAlert] = useState(null);
  const [mapCenterTarget, setMapCenterTarget] = useState(null);
  const [notifPermission, setNotifPermission] = useState(() => getNotificationPermission());
  const [notificationsEnabled, setNotificationsEnabledState] = useState(() => getNotificationsEnabled());
  const [isTogglingNotif, setIsTogglingNotif] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  const monitorStartTime = useRef(Date.now());
  const isLoadedLogsRef = useRef(false);
  const isLoadedInstRef = useRef(false);
  const notifiedLogIdsRef = useRef(new Set());
  const notifiedInstIdsRef = useRef(new Set());
  const readIdsRef = useRef(new Set(readInstructionIds));
  const pendingInstructionRef = useRef(null);
  const pendingReportAlertRef = useRef(null);
  const notificationsEnabledRef = useRef(notificationsEnabled);
  const lastLogsClearRef = useRef(
    loadCachedJson('search_logs_cleared_signal', { clearedAt: 0, includeDangerPins: false })
  );
  const lastInstClearedAtRef = useRef(
    loadCachedJson('companion_inst_cleared_at', 0)
  );

  useEffect(() => {
    notificationsEnabledRef.current = notificationsEnabled;
  }, [notificationsEnabled]);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 3000);
  };

  useEffect(() => {
    readIdsRef.current = new Set(readInstructionIds);
    try {
      localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(readInstructionIds.slice(-100)));
    } catch (e) {
      // 容量制限等は無視
    }
  }, [readInstructionIds]);

  const markInstructionRead = (instId) => {
    if (!instId) return;
    setReadInstructionIds(prev => (prev.includes(instId) ? prev : [...prev, instId]));
  };

  // Service Worker ウォームアップ、通知ONかつ許可済みならWeb Push購読最新化、通信状態監視
  useEffect(() => {
    warmupServiceWorker();
    if (getNotificationsEnabled() && getNotificationPermission() === 'granted') {
      subscribeToWebPush({ role: 'companion', userId: 'companion' });
    }

    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // アプリ内の通知 ON/OFF トグル切り替え
  const handleToggleNotifications = async () => {
    if (isTogglingNotif) return;
    playButtonSound('ui');
    setIsTogglingNotif(true);
    try {
      if (notificationsEnabled) {
        setNotificationsEnabled(false);
        setNotificationsEnabledState(false);
        notificationsEnabledRef.current = false;
        pendingInstructionRef.current = null;
        pendingReportAlertRef.current = null;
        setActiveInstructionAlert(null);
        setActiveReportAlert(null);
        await unsubscribeFromWebPush();
        showToast('通知をOFFにしました');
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
          await subscribeToWebPush({ role: 'companion', userId: 'companion' });
          showToast('通知をONにしました');
        } else if (perm === 'denied') {
          showToast('画面内の通知をONにしました（OS通知は端末設定が必要です）');
        } else {
          showToast('通知をONにしました');
        }
      }
    } finally {
      setIsTogglingNotif(false);
    }
  };

  // スリープ復帰時（画面点灯時）に未確認の指示や報告があれば即座にモーダル＋音を再表示
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && notificationsEnabledRef.current) {
        if (pendingInstructionRef.current) {
          setActiveInstructionAlert(pendingInstructionRef.current);
          pendingInstructionRef.current = null;
        }
        if (pendingReportAlertRef.current) {
          const pendingReport = pendingReportAlertRef.current;
          playReportAlertSound(pendingReport.statusCode);
          setActiveReportAlert(pendingReport);
          pendingReportAlertRef.current = null;
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  // 同行者自身の現在地を端末内のみでGPS取得（省電力化のため地図タブ表示中のみ起動・本部送信はなし）
  useEffect(() => {
    if (activeTab !== 'map') return;
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setCurrentPosition({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude
        });
      },
      (err) => console.warn("Companion GPS watch error:", err),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [activeTab]);

  // 1. 全班の活動報告（search_logs）をリアルタイム監視・集計（通知音＋ポップアップ付き）
  useEffect(() => {
    const applyLogsClearSignal = (signal) => {
      if (!signal || !signal.clearedAt) return;
      const { clearedAt, includeDangerPins } = signal;
      const prevClearedAt = lastLogsClearRef.current?.clearedAt || 0;
      const prevIncludeDanger = Boolean(lastLogsClearRef.current?.includeDangerPins);
      if (clearedAt < prevClearedAt) return;
      if (clearedAt === prevClearedAt && (!includeDangerPins || prevIncludeDanger)) return;

      lastLogsClearRef.current = { clearedAt, includeDangerPins: Boolean(includeDangerPins) };
      saveCachedJson('search_logs_cleared_signal', lastLogsClearRef.current);

      setReportMarkers((prev) => {
        const next = prev.filter((m) => {
          if (!m) return false;
          if (!includeDangerPins && m.statusCode === 'ST05') return true;
          return m.timestamp && m.timestamp > clearedAt;
        });
        saveCachedJson(COMPANION_MARKERS_CACHE_KEY, next);
        return next;
      });
      setRecentLogs((prev) => {
        const next = prev.filter((l) => {
          if (!l) return false;
          if (!includeDangerPins && l.statusCode === 'ST05') return true;
          return l.timestamp && l.timestamp > clearedAt;
        });
        saveCachedJson(COMPANION_LOGS_CACHE_KEY, next);
        return next;
      });
      setMemberTracks((prev) => {
        const next = [];
        prev.forEach((t) => {
          const pts = (t.points || []).filter((p) => p && p.timestamp && p.timestamp > clearedAt);
          if (pts.length > 0) {
            next.push({ ...t, points: pts, latestPoint: pts[pts.length - 1] });
          }
        });
        saveCachedJson(COMPANION_TRACKS_CACHE_KEY, next);
        return next;
      });
      setMembersInfo((prev) => {
        const next = {};
        Object.entries(prev).forEach(([k, v]) => {
          if (v && v.lastSync && v.lastSync > clearedAt) {
            next[k] = v;
          }
        });
        saveCachedJson(COMPANION_MEMBERS_CACHE_KEY, next);
        return next;
      });
    };

    const q = query(collection(db, 'search_logs'), orderBy('timestamp', 'asc'));
    const unsubscribe = onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
      const isFromCache = Boolean(snapshot.metadata?.fromCache);
      const hasPendingWrites = Boolean(snapshot.metadata?.hasPendingWrites);

      // 未同期の空キャッシュのみスキップ（オフライン削除やサーバー確定時は空状態を正しく反映する）
      if (isFromCache && !hasPendingWrites && snapshot.empty) {
        return;
      }

      // 初回読み込み時に既存IDを記録し、キャッシュ→サーバー更新の2段階発火での重複通知を防止
      if (!isLoadedLogsRef.current) {
        snapshot.docs.forEach((docSnap) => {
          notifiedLogIdsRef.current.add(docSnap.id);
        });
      }

      // 新着報告を検知して全班・自班にかかわらず警報音・通知・ポップアップを発動 (通知ON時のみ)
      if (isLoadedLogsRef.current && notificationsEnabledRef.current) {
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
                const statusLabel = STATUS_NAME_MAP[stCode] || '活動報告';

                const alertPayload = {
                  id: docId,
                  userId: uId,
                  userName: uName,
                  statusCode: stCode,
                  statusText: statusLabel,
                  text: message,
                  lat: latNum,
                  lng: lngNum,
                  timestamp: ts || Date.now()
                };

                playReportAlertSound(stCode);
                triggerReportVibration(stCode);
                sendOSNotification(
                  `🚨 活動報告: ${uName} (${statusLabel})`,
                  message ? `「${message}」` : `${uName}より【${statusLabel}】が届きました。`,
                  { tag: `report-${docId}`, data: { id: docId } }
                );
                setActiveReportAlert(alertPayload);
                if (document.visibilityState !== 'visible') {
                  pendingReportAlertRef.current = alertPayload;
                }
              }
            }
          }
        });
      }

      // 全ログをパースしてペイロード送信時刻の昇順に整列
      const parsedLogs = [];
      snapshot.docs.forEach((docSnap) => {
        const data = docSnap.data();
        if (!data.payload) return;
        const parts = data.payload.split(',');
        if (parts.length < 5) return;

        const [userId, userName, statusCode, latStr, lngStr, tsStr, messageText, markerKindRaw] = parts;
        const lat = parseFloat(latStr);
        const lng = parseFloat(lngStr);
        const serverTs = data.timestamp ? data.timestamp.toDate().getTime() : Date.now();
        const timestamp = parseInt(tsStr) || serverTs;
        const message = messageText || '';
        const markerKind = markerKindRaw || '';

        const clearSig = lastLogsClearRef.current;
        if (clearSig?.clearedAt && timestamp <= clearSig.clearedAt) {
          if (clearSig.includeDangerPins || statusCode !== 'ST05') {
            return;
          }
        }

        parsedLogs.push({
          id: docSnap.id,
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

      // 各ユーザーの現在セッション開始時刻と初回「開始」ピンを算出
      const SESSION_GAP_MS = 12 * 60 * 60 * 1000;
      const MARKER_RETENTION_MS = 72 * 60 * 60 * 1000;
      const nowMs = Date.now();
      const userSessionStartTimes = {};
      const userHasStartedSession = {};
      const userLastActivityTime = {};

      parsedLogs.forEach((log) => {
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

      const tracksMap = {};
      const latestMembers = {};

      parsedLogs.forEach((log) => {
        // 10分おき足跡(ST00)と2回目以降の現在地報告(ST01 POINT)の座標を72時間分の丸点として蓄積
        if ((log.statusCode === 'ST00' || (log.statusCode === 'ST01' && !log.isStartPin)) && (nowMs - log.timestamp) <= MARKER_RETENTION_MS) {
          if (!tracksMap[log.userId]) {
            tracksMap[log.userId] = {
              userId: log.userId,
              userName: log.userName,
              points: []
            };
          }
          if (log.userName) tracksMap[log.userId].userName = log.userName;
          tracksMap[log.userId].points.push({ lat: log.lat, lng: log.lng, timestamp: log.timestamp });
        }

        if (log.statusCode !== 'ST05' && log.statusCode !== 'ST00') {
          latestMembers[log.userId] = {
            userId: log.userId,
            userName: log.userName,
            statusCode: log.statusCode,
            lat: log.lat,
            lng: log.lng,
            lastSync: log.timestamp,
            message: log.message
          };
        } else if (log.statusCode === 'ST00') {
          if (latestMembers[log.userId] && latestMembers[log.userId].statusCode !== 'ST06') {
            latestMembers[log.userId].lat = log.lat;
            latestMembers[log.userId].lng = log.lng;
            latestMembers[log.userId].lastSync = log.timestamp;
            if (log.userName) latestMembers[log.userId].userName = log.userName;
          }
        }
      });

      const activeUserIds = new Set(
        Object.values(latestMembers)
          .filter((m) => {
            if (m.statusCode === 'ST06') return false;
            return (nowMs - m.lastSync) <= SESSION_GAP_MS;
          })
          .map((m) => m.userId)
      );

      // 72時間以内の足跡ドットとアクティブ団員の現在地ラベル情報を統合
      const allTrackUserIds = new Set([...Object.keys(tracksMap), ...activeUserIds]);
      const activeTracks = [];
      allTrackUserIds.forEach((uId) => {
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

      const activeMarkers = parsedLogs.filter((log) => {
        const isReportPin = ['ST02', 'ST03', 'ST04', 'ST05', 'ST06'].includes(log.statusCode) || (log.statusCode === 'ST01' && log.isStartPin);
        if (!isReportPin) return false;
        if (log.statusCode === 'ST05') return true;
        return (nowMs - log.timestamp) <= MARKER_RETENTION_MS;
      });

      const uniqueMarkers = [];
      const seenKeys = new Set();
      activeMarkers.forEach((log) => {
        const key = log.id || `${log.userId}-${log.statusCode}-${log.timestamp}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          uniqueMarkers.push(log);
        }
      });

      const nextRecentLogs = [...parsedLogs].filter((l) => l.statusCode !== 'ST00').reverse().slice(0, 30);
      setRecentLogs(nextRecentLogs);
      setReportMarkers(uniqueMarkers);
      setMemberTracks(activeTracks);
      setMembersInfo(latestMembers);

      // オフライン／衛星再起動時に即復元できるよう端末内へキャッシュ保存
      saveCachedJson(COMPANION_LOGS_CACHE_KEY, nextRecentLogs);
      saveCachedJson(COMPANION_MARKERS_CACHE_KEY, uniqueMarkers);
      saveCachedJson(COMPANION_TRACKS_CACHE_KEY, activeTracks);
      saveCachedJson(COMPANION_MEMBERS_CACHE_KEY, latestMembers);

      isLoadedLogsRef.current = true;
    });

    // 本部からの一括削除シグナルを受信したときも地図マーク・足跡・班状況を即時整理
    const controlLogsUnsub = onSnapshot(
      doc(db, 'system_control', 'search_logs'),
      { includeMetadataChanges: true },
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (data?.clearedAt) {
            applyLogsClearSignal({
              clearedAt: data.clearedAt,
              includeDangerPins: Boolean(data.includeDangerPins)
            });
          }
        }
      },
      (err) => console.warn("Companion logs control listener error:", err)
    );

    return () => {
      unsubscribe();
      controlLogsUnsub();
    };
  }, []);

  // 2. 本部からの全体指示（target === 'all'）をリアルタイム監視
  useEffect(() => {
    const q = query(
      collection(db, 'instructions'),
      orderBy('timestamp', 'desc'),
      limit(20)
    );

    const unsubscribe = onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
      const isFromCache = Boolean(snapshot.metadata?.fromCache);
      const hasPendingWrites = Boolean(snapshot.metadata?.hasPendingWrites);

      if (snapshot.empty) {
        // サーバー実同期またはローカル削除反映時は確実に空クリア（未同期の空キャッシュでは消さない）
        if (!isFromCache || hasPendingWrites) {
          setInstructionsList([]);
          saveCachedJson(COMPANION_INST_CACHE_KEY, []);
        }
        isLoadedInstRef.current = true;
        return;
      }

      if (!isLoadedInstRef.current) {
        snapshot.docs.forEach((docSnap) => {
          notifiedInstIdsRef.current.add(docSnap.id);
        });
      }

      const allInsts = [];
      snapshot.docs.forEach((docSnap) => {
        const data = docSnap.data();
        if (data.target === 'all') {
          const msgTs = data.timestamp?.toMillis() || Date.now();
          if (msgTs > (lastInstClearedAtRef.current || 0)) {
            allInsts.push({
              id: docSnap.id,
              text: data.text || '',
              timestamp: msgTs
            });
          }
        }
      });

      if (isLoadedInstRef.current && notificationsEnabledRef.current) {
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const docId = change.doc.id;
            const data = change.doc.data();
            if (data.target !== 'all') return;
            const msgTimestamp = data.timestamp?.toMillis() || Date.now();
            if (
              msgTimestamp > monitorStartTime.current &&
              !notifiedInstIdsRef.current.has(docId) &&
              !readIdsRef.current.has(docId)
            ) {
              notifiedInstIdsRef.current.add(docId);
              const newMsg = {
                id: docId,
                text: data.text || '',
                timestamp: msgTimestamp
              };
              setActiveInstructionAlert(newMsg);
              if (document.visibilityState !== 'visible') {
                pendingInstructionRef.current = newMsg;
              }
              sendOSNotification('🚨 本部からの全体指示', newMsg.text, {
                tag: `inst-${docId}`,
                vibrate: [1500, 200, 1500, 200, 1500, 200, 3000],
                data: { id: docId }
              });
            }
          }
        });
      }

      setInstructionsList(allInsts);
      saveCachedJson(COMPANION_INST_CACHE_KEY, allInsts);
      isLoadedInstRef.current = true;
    });

    // 本部からの一括削除シグナルを受信したら表示リストもクリア
    const controlUnsub = onSnapshot(
      doc(db, 'system_control', 'instructions'),
      { includeMetadataChanges: true },
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (data.clearedAt) {
            const nextClearedAt = Math.max(lastInstClearedAtRef.current || 0, data.clearedAt);
            lastInstClearedAtRef.current = nextClearedAt;
            saveCachedJson('companion_inst_cleared_at', nextClearedAt);
            setInstructionsList((prev) => {
              const next = prev.filter((m) => m.timestamp > nextClearedAt);
              saveCachedJson(COMPANION_INST_CACHE_KEY, next);
              return next;
            });
          }
        }
      },
      (err) => console.warn("Companion control listener error:", err)
    );

    return () => {
      unsubscribe();
      controlUnsub();
    };
  }, []);

  // アクティブな捜索班一覧
  const activeMembersList = Object.values(membersInfo).filter((m) => {
    if (m.statusCode === 'ST06') return false;
    return (Date.now() - m.lastSync) <= 12 * 60 * 60 * 1000;
  });

  const hasUnreadInstruction = instructionsList.some((m) => !readInstructionIds.includes(m.id));

  const locateOnMap = (lat, lng) => {
    if (typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) return;
    playButtonSound('ui');
    setMapCenterTarget({ lat, lng, zoom: 16, time: Date.now() });
    setActiveTab('map');
  };

  return (
    <div
      onClick={unlockAudio}
      onTouchStart={unlockAudio}
      className="fixed inset-0 flex flex-col h-[100dvh] w-full bg-gray-950 text-white overflow-hidden z-0"
    >
      {/* 本部全体指示の大音量警報モーダル */}
      <NotificationManager
        activeAlert={activeInstructionAlert}
        onClear={() => {
          if (activeInstructionAlert?.id) {
            markInstructionRead(activeInstructionAlert.id);
          }
          setActiveInstructionAlert(null);
          window.scrollTo(0, 0);
        }}
      />

      {/* 他班・リーダーの活動報告ポップアップモーダル */}
      <ReportAlertModal
        alert={activeReportAlert}
        onClose={() => {
          playButtonSound('ui');
          setActiveReportAlert(null);
        }}
        onLocate={(alert) => {
          locateOnMap(alert.lat, alert.lng);
          setActiveReportAlert(null);
        }}
      />

      {/* 統一ヘッダー */}
      <AppHeader
        centerContent={
          <>
            <button
              type="button"
              onClick={() => {
                playButtonSound('ui');
                setActiveTab('map');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-black inline-flex items-center gap-1.5 transition-all cursor-pointer relative ${
                activeTab === 'map'
                  ? 'bg-white text-[#1e3a8a] shadow-sm'
                  : 'text-white/85 hover:text-white hover:bg-white/10'
              }`}
            >
              <MapPin size={14} />
              地図
            </button>
            <button
              type="button"
              onClick={() => {
                playButtonSound('ui');
                setActiveTab('status');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-black inline-flex items-center gap-1.5 transition-all cursor-pointer relative ${
                activeTab === 'status'
                  ? 'bg-white text-[#1e3a8a] shadow-sm'
                  : 'text-white/85 hover:text-white hover:bg-white/10'
              }`}
            >
              <Users size={14} />
              各班の状況
              {activeMembersList.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-black leading-none">
                  {activeMembersList.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                playButtonSound('ui');
                setActiveTab('instructions');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-black inline-flex items-center gap-1.5 transition-all cursor-pointer relative ${
                activeTab === 'instructions'
                  ? 'bg-white text-[#1e3a8a] shadow-sm'
                  : 'text-white/85 hover:text-white hover:bg-white/10'
              }`}
            >
              <Mail size={14} />
              本部指示
              {hasUnreadInstruction && (
                <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
              )}
            </button>
          </>
        }
        rightContent={
          <>
            <span className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-emerald-500/25 border border-emerald-300/40 text-emerald-100 whitespace-nowrap">
              <Eye size={12} /> 同行者（閲覧専用）
            </span>
            <button
              type="button"
              disabled={isTogglingNotif}
              onClick={handleToggleNotifications}
              title={notificationsEnabled ? '通知をOFFにする' : '通知をONにする'}
              className={`hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-black transition-all active:scale-95 disabled:opacity-50 cursor-pointer whitespace-nowrap ${
                notificationsEnabled
                  ? 'bg-white text-[#1e3a8a] hover:bg-blue-50 shadow-sm'
                  : 'bg-black/30 hover:bg-black/45 border border-white/20 text-white/85'
              }`}
            >
              {notificationsEnabled ? '🔔 通知ON' : '🔕 通知OFF'}
            </button>
            {onGoBack && (
              <button
                type="button"
                onClick={() => {
                  playButtonSound('ui');
                  onGoBack();
                }}
                className="px-2 md:px-3 py-1.5 rounded-xl bg-black/30 hover:bg-black/45 border border-white/20 text-white text-xs font-black inline-flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                title="役割選択画面に戻る"
              >
                <LogOut size={15} className="rotate-180" />
                <span className="hidden md:inline">戻る</span>
              </button>
            )}
          </>
        }
        bottomContent={
          <div
            className={`bg-gray-900 border-b border-gray-800 px-3 md:px-5 py-2 space-y-2 ${
              notificationsEnabled && notifPermission === 'default' ? '' : 'md:hidden'
            }`}
          >
            {/* スマホ用ステータス行 */}
            <div className="flex md:hidden items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-950 text-emerald-400 border border-emerald-500/40">
                <Eye size={10} /> 同行者（閲覧専用）
              </span>
              <button
                type="button"
                disabled={isTogglingNotif}
                onClick={handleToggleNotifications}
                title={notificationsEnabled ? '通知をOFFにする' : '通知をONにする'}
                className={`px-2.5 py-1 rounded-full text-[10px] font-black border transition-all active:scale-95 disabled:opacity-50 ${
                  notificationsEnabled
                    ? 'bg-emerald-950/70 text-emerald-300 border-emerald-500/40'
                    : 'bg-gray-800 text-gray-400 border-gray-700'
                }`}
              >
                {notificationsEnabled ? '🔔 通知ON' : '🔕 通知OFF'}
              </button>
            </div>

            {/* スリープ通知許可を促すバナー (通知ONかつ未許可の場合のみ表示) */}
            {notificationsEnabled && notifPermission === 'default' && (
              <div className="bg-yellow-950/40 border border-yellow-700/50 p-2 rounded-xl flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-base animate-bounce">🔔</span>
                  <p className="text-[10px] text-yellow-300 font-bold leading-tight">
                    スリープ・画面ロック中の指令通知を有効にしますか？
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    playButtonSound('ui');
                    const res = await requestNotificationPermission();
                    setNotifPermission(res);
                    if (res === 'granted') {
                      subscribeToWebPush({ role: 'companion', userId: 'companion' });
                    }
                  }}
                  className="py-1 px-2.5 bg-yellow-400 hover:bg-yellow-500 active:scale-95 text-black text-[10px] font-black rounded-lg shrink-0 transition-all shadow"
                >
                  通知を許可する
                </button>
              </div>
            )}
          </div>
        }
      />

      {/* メインコンテンツ */}
      <main className="flex-1 relative overflow-hidden">
        {toastMessage && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-40 bg-rescue-600 text-white text-xs font-black px-4 py-2 rounded-full shadow-lg">
            {toastMessage}
          </div>
        )}
        {/* タブ1: 地図 (閲覧専用のため削除コールバックは渡さない) */}
        {activeTab === 'map' && (
          <div className="w-full h-full">
            <OfflineMap
              currentPosition={currentPosition}
              memberTracks={memberTracks}
              reportMarkers={reportMarkers}
              centerTarget={mapCenterTarget}
              onButtonPress={() => playButtonSound('ui')}
            />
          </div>
        )}

        {/* タブ2: 各班の状況一覧 */}
        {activeTab === 'status' && (
          <div className="h-full p-4 overflow-y-auto space-y-6">
            {/* 活動中の班カード */}
            <section className="space-y-3">
              <div className="flex justify-between items-center">
                <h2 className="text-xs font-black text-gray-300 tracking-wider uppercase flex items-center gap-1.5">
                  <Users size={14} className="text-emerald-400" /> 捜索中の班(分団)
                </h2>
                <span className="bg-emerald-600 text-white text-xs font-black px-3 py-0.5 rounded-full">
                  {activeMembersList.length}班
                </span>
              </div>

              {activeMembersList.length === 0 ? (
                <div className="bg-gray-900/50 border border-gray-800 rounded-2xl p-6 text-center text-gray-500 text-xs font-bold">
                  現在捜索中の班(分団)はありません
                </div>
              ) : (
                <div className="space-y-2.5">
                  {activeMembersList.map((member) => {
                    const status = STATUS_MAP[member.statusCode] || {
                      text: '不明',
                      color: 'text-gray-400 bg-gray-800 border-gray-700'
                    };
                    const hasCoord = !isNaN(member.lat) && !isNaN(member.lng);
                    return (
                      <div key={member.userId} className="bg-gray-900/80 border border-gray-800 p-4 rounded-2xl space-y-2.5 shadow-lg">
                        <div className="flex justify-between items-center border-b border-gray-800 pb-2">
                          <div>
                            <p className="text-base font-black text-white">{member.userName}</p>
                            <p className="text-[10px] text-gray-500 font-mono">ID: {member.userId}</p>
                          </div>
                          <span className={`text-xs font-black px-3 py-1 rounded-lg border shadow-sm ${status.color}`}>
                            {status.text}
                          </span>
                        </div>

                        {member.message && (
                          <div className="bg-orange-950/30 border border-orange-900/50 p-2.5 rounded-lg flex items-start gap-2 text-xs">
                            <MessageSquare size={14} className="text-orange-400 shrink-0 mt-0.5" />
                            <div>
                              <span className="text-[9px] font-black text-orange-400 block mb-0.5">伝達事項:</span>
                              <p className="text-white font-bold leading-relaxed">{member.message}</p>
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between text-xs pt-0.5">
                          <div className="font-mono text-[11px] text-gray-400">
                            更新: <span className="text-white font-bold">{new Date(member.lastSync).toLocaleTimeString()}</span>
                            {hasCoord && (
                              <span className="block text-[10px] text-yellow-400/90 mt-0.5">
                                {member.lat.toFixed(5)}, {member.lng.toFixed(5)}
                              </span>
                            )}
                          </div>
                          {hasCoord && (
                            <button
                              type="button"
                              onClick={() => locateOnMap(member.lat, member.lng)}
                              className="px-3 py-1.5 bg-gray-800 hover:bg-gray-700 active:scale-95 text-white text-xs font-black rounded-lg border border-gray-700 flex items-center gap-1 transition-all"
                            >
                              <Compass size={13} className="text-rescue-400" /> 地図で確認
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 最新の報告履歴 (直近30件) */}
            <section className="space-y-3 pb-4">
              <h2 className="text-xs font-black text-gray-300 tracking-wider uppercase flex items-center gap-1.5">
                <Radio size={14} className="text-rescue-500" /> 最新の活動報告履歴
              </h2>

              {recentLogs.length === 0 ? (
                <div className="bg-gray-900/50 border border-gray-800 rounded-2xl p-6 text-center text-gray-500 text-xs font-bold">
                  受信履歴はありません
                </div>
              ) : (
                <div className="space-y-2">
                  {recentLogs.map((log) => {
                    const status = STATUS_MAP[log.statusCode] || {
                      text: log.statusCode || '報告',
                      color: 'text-gray-300 bg-gray-800 border-gray-700'
                    };
                    const hasCoord = !isNaN(log.lat) && !isNaN(log.lng);
                    return (
                      <div key={log.id} className="p-3 bg-gray-900/70 rounded-xl border border-gray-800 space-y-1.5">
                        <div className="flex justify-between items-center">
                          <span className="text-xs font-black text-white">
                            {log.userName} <span className="text-[10px] text-gray-400 font-mono">({log.userId})</span>
                          </span>
                          <span className="text-[11px] font-mono text-gray-400 font-bold">
                            {new Date(log.timestamp).toLocaleTimeString()}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-[11px] font-black px-2.5 py-0.5 rounded border ${status.color}`}>
                            {status.text}
                          </span>
                          {hasCoord && (
                            <button
                              type="button"
                              onClick={() => locateOnMap(log.lat, log.lng)}
                              className="px-2.5 py-1 bg-gray-800 hover:bg-gray-700 active:scale-95 text-[10px] font-black text-gray-200 rounded-md border border-gray-700 flex items-center gap-1"
                            >
                              <MapPin size={11} className="text-rescue-400" /> 地図
                            </button>
                          )}
                        </div>
                        {log.message && (
                          <p className="text-xs font-bold text-yellow-300 bg-orange-950/30 border border-orange-900/50 rounded px-2.5 py-1.5">
                            「{log.message}」
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* タブ3: 本部からの全体指示 */}
        {activeTab === 'instructions' && (
          <div className="h-full p-4 overflow-y-auto space-y-3">
            <h2 className="text-xs font-black text-gray-400 tracking-wider uppercase mb-2">
              本部からの全体指示（閲覧専用）
            </h2>
            {instructionsList.length === 0 ? (
              <div className="text-center py-12 text-gray-600">
                <Mail size={36} className="mx-auto mb-2 opacity-35" />
                <p className="text-xs">現在、本部からの全体指示はありません</p>
              </div>
            ) : (
              instructionsList.map((msg) => {
                const isRead = readInstructionIds.includes(msg.id);
                return (
                  <div
                    key={msg.id}
                    onClick={() => {
                      if (!isRead) {
                        playButtonSound('ui');
                        markInstructionRead(msg.id);
                      }
                    }}
                    className={`p-4 rounded-xl border flex gap-3 transition-all cursor-pointer ${
                      isRead
                        ? 'bg-gray-900/40 border-gray-800/80 text-gray-400'
                        : 'bg-red-950/30 border-red-700/70 text-white shadow-md'
                    }`}
                  >
                    <div className="flex-1 space-y-1">
                      <p className="text-sm font-black leading-snug">{msg.text}</p>
                      <p className="text-[10px] font-mono opacity-60">
                        {new Date(msg.timestamp).toLocaleString()}
                      </p>
                    </div>
                    {!isRead && (
                      <span className="w-2.5 h-2.5 rounded-full bg-red-500 self-center animate-pulse shrink-0" />
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </main>

      {/* フッターナビゲーション (3タブ・スマホ表示のみ) */}
      <footer className="md:hidden bg-gray-900 border-t border-gray-800 grid grid-cols-3 text-center z-10">
        <button
          type="button"
          onClick={() => {
            playButtonSound('ui');
            setActiveTab('map');
          }}
          className={`py-4 flex flex-col items-center gap-1 font-black transition-all ${
            activeTab === 'map' ? 'text-emerald-400 bg-gray-950' : 'text-gray-400'
          }`}
        >
          <MapPin size={18} />
          <span className="text-[10px]">地図</span>
        </button>

        <button
          type="button"
          onClick={() => {
            playButtonSound('ui');
            setActiveTab('status');
          }}
          className={`py-4 flex flex-col items-center gap-1 font-black transition-all relative ${
            activeTab === 'status' ? 'text-emerald-400 bg-gray-950' : 'text-gray-400'
          }`}
        >
          <Users size={18} />
          <span className="text-[10px]">各班の状況</span>
          {activeMembersList.length > 0 && (
            <span className="absolute top-2 right-6 px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[9px] font-bold">
              {activeMembersList.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            playButtonSound('ui');
            setActiveTab('instructions');
          }}
          className={`py-4 flex flex-col items-center gap-1 font-black transition-all relative ${
            activeTab === 'instructions' ? 'text-emerald-400 bg-gray-950' : 'text-gray-400'
          }`}
        >
          <Mail size={18} />
          <span className="text-[10px]">本部指示</span>
          {hasUnreadInstruction && (
            <span className="absolute top-3 right-8 w-2 h-2 rounded-full bg-red-500 animate-ping" />
          )}
        </button>
      </footer>
    </div>
  );
}
