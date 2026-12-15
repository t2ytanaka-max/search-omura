import React, { useState, useEffect, useRef } from 'react';
import { Play, MapPin, Send, Mail, CheckCircle, AlertTriangle, RefreshCw, LogOut } from 'lucide-react';
import OfflineMap from '../components/OfflineMap';
import AppHeader from '../components/AppHeader';
import { collection, query, onSnapshot, doc, deleteDoc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import NotificationManager from '../components/NotificationManager';
import ReportAlertModal from '../components/ReportAlertModal';
import { useSyncQueue } from '../hooks/useSyncQueue';
import { addToQueue, getQueue, clearMessages } from '../lib/db';
import { STATUS_NAME_MAP, unlockAudio, playButtonSound, playReportAlertSound, triggerReportVibration } from '../lib/audio';
import { loadCachedJson, saveCachedJson, pruneExpiredMarkers, pruneExpiredTracks } from '../lib/offlineCache';
import {
  subscribeToWebPush,
  getNotificationsEnabled,
  setNotificationsEnabled,
  unsubscribeFromWebPush
} from '../lib/pushSubscription';

import { requestNotificationPermission, getNotificationPermission, sendOSNotification, warmupServiceWorker } from '../lib/notification';

const MEMBER_TRACKS_CACHE_KEY = 'search_member_tracks_cache';
const MEMBER_MARKERS_CACHE_KEY = 'search_member_markers_cache';

const REPORT_TEMPLATES = [
  { code: 'ST01', text: '捜索開始', color: 'bg-blue-600 active:bg-blue-700' },
  { code: 'ST02', text: '異状なし', color: 'bg-emerald-600 active:bg-emerald-700' },
  { code: 'ST03', text: '要救助者を発見', color: 'bg-yellow-500 active:bg-yellow-600 text-black' },
  { code: 'ST04', text: '救助要請（応援）', color: 'bg-red-600 active:bg-red-700' },
  { code: 'ST05', text: '危険箇所（滑落注意）', color: 'bg-purple-600 active:bg-purple-700' },
  { code: 'ST06', text: '捜索終了', color: 'bg-gray-600 active:bg-gray-700' }
];

export default function MemberView({ onGoBack }) {
  const [activeTab, setActiveTab] = useState('report'); // report, map, messages, queue
  const [userName, setUserName] = useState(() => localStorage.getItem('search_member_name') || '');
  const [userId] = useState(() => {
    let id = localStorage.getItem('search_member_id');
    if (!id) {
      id = 'D' + Math.floor(100 + Math.random() * 900); // 団員ID（例: D124）
      localStorage.setItem('search_member_id', id);
    }
    return id;
  });
  
  const [currentPosition, setCurrentPosition] = useState(null);
  const [isSearching, setIsSearching] = useState(() => {
    return localStorage.getItem('search_is_searching') === 'true';
  });
  const [notifPermission, setNotifPermission] = useState(() => getNotificationPermission());
  const [notificationsEnabled, setNotificationsEnabledState] = useState(() => getNotificationsEnabled());
  const [isTogglingNotif, setIsTogglingNotif] = useState(false);
  const notificationsEnabledRef = useRef(notificationsEnabled);
  const autoReportTimerRef = useRef(null);

  useEffect(() => {
    notificationsEnabledRef.current = notificationsEnabled;
  }, [notificationsEnabled]);
  const [activeAlert, setActiveAlert] = useState(null);
  const [toastMessage, setToastMessage] = useState('');
  const [messageText, setMessageText] = useState('');
  const [isRetrying, setIsRetrying] = useState(false);
  const [myReports, setMyReports] = useState(() => {
    return pruneExpiredMarkers(loadCachedJson('search_my_reports', []));
  });

  const [myPath, setMyPath] = useState(() => {
    return loadCachedJson('search_my_path', []);
  });

  useEffect(() => {
    localStorage.setItem('search_my_reports', JSON.stringify(myReports));
  }, [myReports]);

  // アプリ起動時に Service Worker 通知エンジンを即座にウォームアップし、通知ONかつ許可済みならWeb Push購読を最新化
  useEffect(() => {
    warmupServiceWorker();
    if (getNotificationsEnabled() && getNotificationPermission() === 'granted') {
      subscribeToWebPush({ role: 'leader', userId });
    }
  }, [userId]);

  const [memberTracks, setMemberTracks] = useState(() =>
    pruneExpiredTracks(loadCachedJson(MEMBER_TRACKS_CACHE_KEY, []))
  ); // 他の班の軌跡データ (ST01〜ST04, ST06)
  const [sharedDangerMarkers, setSharedDangerMarkers] = useState(() =>
    pruneExpiredMarkers(loadCachedJson(MEMBER_MARKERS_CACHE_KEY, []))
  ); // 他の班からも共有された危険箇所ピン (ST05)
  const [hasServerSynced, setHasServerSynced] = useState(false); // サーバーと実同期完了したかのフラグ
  const [activeReportAlert, setActiveReportAlert] = useState(null); // 他班からの報告ポップアップ
  const [mapCenterTarget, setMapCenterTarget] = useState(null); // 地図移動ターゲット座標
  const monitorStartTimeRef = useRef(Date.now());
  const isLoadedLogsRef = useRef(false);
  const notifiedLogIdsRef = useRef(new Set());
  const pendingReportAlertRef = useRef(null);
  const queueCountRef = useRef(0);
  const lastLogsClearRef = useRef(
    loadCachedJson('search_logs_cleared_signal', { clearedAt: 0, includeDangerPins: false })
  );

  const AUTO_POINT_INTERVAL_MS = 10 * 60 * 1000; // 10分に1回の自動足跡記録間隔
  const TRACK_RETENTION_MS = 72 * 60 * 60 * 1000; // 足跡ポイントの72時間保持
  const lastAutoPointTimeRef = useRef(
    parseInt(localStorage.getItem('search_last_auto_point_time') || '0', 10) || 0
  );
  const userNameRef = useRef(userName);
  const isSearchingRef = useRef(isSearching);
  const myPathRef = useRef(myPath);

  useEffect(() => {
    userNameRef.current = userName;
  }, [userName]);

  useEffect(() => {
    isSearchingRef.current = isSearching;
  }, [isSearching]);

  useEffect(() => {
    myPathRef.current = myPath;
  }, [myPath]);

  // 72時間を超えた古いローカル足跡ポイントを自動整理
  useEffect(() => {
    const now = Date.now();
    setMyPath(prev => {
      const filtered = prev.filter(p => p.timestamp && (now - p.timestamp) <= TRACK_RETENTION_MS);
      if (filtered.length !== prev.length) {
        localStorage.setItem('search_my_path', JSON.stringify(filtered));
        return filtered;
      }
      return prev;
    });
  }, []);

  // 他の班の現在位置・軌跡および危険箇所ピンをFirestoreからリアルタイム同期
  useEffect(() => {
    const applyLogsClearSignal = (signal) => {
      if (!signal || !signal.clearedAt) return;
      const { clearedAt, includeDangerPins } = signal;
      const prevClearedAt = lastLogsClearRef.current?.clearedAt || 0;
      const prevIncludeDanger = Boolean(lastLogsClearRef.current?.includeDangerPins);
      // 同一シグナルの再適用は避けつつ、新しい削除または危険箇所も含む昇格削除を適用
      if (clearedAt < prevClearedAt) return;
      if (clearedAt === prevClearedAt && (!includeDangerPins || prevIncludeDanger)) return;

      lastLogsClearRef.current = { clearedAt, includeDangerPins: Boolean(includeDangerPins) };
      saveCachedJson('search_logs_cleared_signal', lastLogsClearRef.current);

      setMyReports((prev) =>
        prev.filter((r) => {
          if (!r) return false;
          if (!includeDangerPins && r.statusCode === 'ST05') return true;
          return r.timestamp && r.timestamp > clearedAt;
        })
      );
      setMyPath((prev) => {
        const next = prev.filter((p) => p && p.timestamp && p.timestamp > clearedAt);
        if (next.length !== prev.length) {
          localStorage.setItem('search_my_path', JSON.stringify(next));
          return next;
        }
        return prev;
      });
      setSharedDangerMarkers((prev) => {
        const next = prev.filter((m) => {
          if (!m) return false;
          if (!includeDangerPins && m.statusCode === 'ST05') return true;
          return m.timestamp && m.timestamp > clearedAt;
        });
        saveCachedJson(MEMBER_MARKERS_CACHE_KEY, next);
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
        saveCachedJson(MEMBER_TRACKS_CACHE_KEY, next);
        return next;
      });
    };

    const q = query(collection(db, 'search_logs'));
    const unsubscribe = onSnapshot(q, { includeMetadataChanges: true }, (snapshot) => {
      const isFromCache = Boolean(snapshot.metadata?.fromCache);
      const hasPendingWrites = Boolean(snapshot.metadata?.hasPendingWrites);

      // 未同期の空キャッシュのみスキップ（オフライン削除やサーバー確定時は空状態を反映する）
      if (isFromCache && !hasPendingWrites && snapshot.empty) {
        return;
      }

      // 初回読み込み時に既存ドキュメントIDを記録し、キャッシュ→サーバー更新の2段階発火での誤鳴動を防止
      if (!isLoadedLogsRef.current) {
        snapshot.docs.forEach((docSnap) => {
          notifiedLogIdsRef.current.add(docSnap.id);
        });
      }

      // 他班（他端末）からの新着報告・メッセージがあれば警報音・通知・ポップアップを発動 (通知ON時のみ)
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
              const uId = parts[0] || '';
              const stCode = parts[2] || '';
              // 10分おきの自動足跡ポイント (ST00) は警報音・通知・ポップアップを出さず静かに地図へ点だけ追加する
              if (stCode === 'ST00') return;
              if (ts && ts > monitorStartTimeRef.current && uId !== userId) {
                notifiedLogIdsRef.current.add(docId);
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
                  `🚨 他班からの報告: ${uName} (${statusLabel})`,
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

      const parsedLogs = [];
      const tracksMap = {};
      const latestMembers = {};
      const dangerMarkers = [];

      snapshot.docs.forEach(docSnap => {
        const data = docSnap.data();
        if (!data.payload) return;
        const parts = data.payload.split(',');
        if (parts.length < 5) return;
        const [uId, uName, statusCode, latStr, lngStr, tsStr, messageText, markerKindRaw] = parts;
        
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

        const logEntry = {
          id: docSnap.id,
          userId: uId,
          userName: uName,
          statusCode,
          lat,
          lng,
          timestamp,
          message,
          markerKind
        };
        parsedLogs.push(logEntry);
      });

      // タイムスタンプで昇順にソート (時系列順)
      parsedLogs.sort((a, b) => a.timestamp - b.timestamp);

      // 各ユーザーの現在セッション開始時刻と初回「開始」ピンを算出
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

      // 各ログのパース処理
      parsedLogs.forEach(log => {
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

        // 危険箇所 (ST05) は地図ピン専用のため団員ステータス判定から除外
        if (log.statusCode !== 'ST05' && log.statusCode !== 'ST00') {
          latestMembers[log.userId] = {
            userId: log.userId,
            userName: log.userName,
            statusCode: log.statusCode,
            lat: log.lat,
            lng: log.lng,
            lastSync: log.timestamp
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

      // アクティブな団員 (下山終了 ST06 でなく、かつ12時間以内に同期あり) の軌跡のみに絞り込む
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

      // 報告ピンは ST05(危険箇所) を無期限表示、初回捜索開始(ST01 START)・ST02/ST03/ST04/ST06(活動終了) は72時間(3日間)保持する
      parsedLogs.forEach(log => {
        const isReportPin = ['ST02', 'ST03', 'ST04', 'ST05', 'ST06'].includes(log.statusCode) || (log.statusCode === 'ST01' && log.isStartPin);
        if (!isReportPin) return;
        if (log.statusCode !== 'ST05' && (nowMs - log.timestamp) > MARKER_RETENTION_MS) {
          return;
        }
        dangerMarkers.push({
          id: log.id,
          userId: log.userId,
          lat: log.lat,
          lng: log.lng,
          statusCode: log.statusCode,
          userName: log.userName,
          timestamp: log.timestamp
        });
      });

      setSharedDangerMarkers(dangerMarkers);
      setMemberTracks(activeTracks);
      saveCachedJson(MEMBER_MARKERS_CACHE_KEY, dangerMarkers);
      saveCachedJson(MEMBER_TRACKS_CACHE_KEY, activeTracks);
      if (!isFromCache) {
        setHasServerSynced(true);
        // サーバー実同期完了かつ送信待ちキューが空のとき、本部削除済みの古いローカルピン・足跡も確実に掃除する
        if (queueCountRef.current === 0) {
          const serverMarkerIdSet = new Set(dangerMarkers.map((m) => m.id));
          setMyReports((prev) => {
            const next = prev.filter((r) => {
              if (!r) return false;
              if (r.statusCode !== 'ST05' && r.timestamp && (nowMs - r.timestamp) > MARKER_RETENTION_MS) {
                return false;
              }
              if (r.id && r.id.startsWith('doc-') && (!r.timestamp || (nowMs - r.timestamp) > 15000)) {
                return serverMarkerIdSet.has(r.id);
              }
              return true;
            });
            return next.length === prev.length ? prev : next;
          });

          const serverMyTrack = activeTracks.find((t) => t.userId === userId);
          const serverMyPointTs = new Set((serverMyTrack?.points || []).map((p) => p.timestamp));
          setMyPath((prev) => {
            const next = prev.filter((p) => {
              if (!p || !p.timestamp || (nowMs - p.timestamp) > TRACK_RETENTION_MS) return false;
              if ((nowMs - p.timestamp) > 15000) {
                return serverMyPointTs.has(p.timestamp);
              }
              return true;
            });
            if (next.length !== prev.length) {
              localStorage.setItem('search_my_path', JSON.stringify(next));
              return next;
            }
            return prev;
          });
        }
      }
      isLoadedLogsRef.current = true;
    });

    // 本部からの一括削除シグナルを受信したときもローカルピン・足跡を即時整理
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
      (err) => console.warn("Member logs control listener error:", err)
    );

    return () => {
      unsubscribe();
      controlLogsUnsub();
    };
  }, [userId]);

  // UTF-8のバイト数を計算するヘルパー
  const getByteLength = (str) => {
    return new TextEncoder().encode(str).length;
  };

  const pendingInstructionRef = useRef(null);

  // 10分おきの単発GPS取得＆サイレント足跡ポイント送信 (ST00)
  const recordAutoTrackPoint = () => {
    if (!isSearchingRef.current || !userNameRef.current) return;
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        if (!isSearchingRef.current) return;
        const newLat = pos.coords.latitude;
        const newLng = pos.coords.longitude;
        const now = Date.now();

        // 1. デバイスのGPS速度センサーによるフィルタリング (時速15km超 = 4.17 m/s超は車両移動中としてスキップ)
        const gpsSpeed = pos.coords.speed;
        if (typeof gpsSpeed === 'number' && gpsSpeed > 4.17) {
          lastAutoPointTimeRef.current = now;
          localStorage.setItem('search_last_auto_point_time', String(now));
          return;
        }

        // 2. 直近足跡との距離・経過時間から簡易速度を算出して車両移動を除外
        const currentPath = myPathRef.current;
        if (currentPath.length > 0) {
          const last = currentPath[currentPath.length - 1];
          const timeSec = (now - last.timestamp) / 1000;
          if (timeSec > 0) {
            const R = 6371000;
            const dLat = (newLat - last.lat) * Math.PI / 180;
            const dLon = (newLng - last.lng) * Math.PI / 180;
            const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                      Math.cos(last.lat * Math.PI / 180) * Math.cos(newLat * Math.PI / 180) *
                      Math.sin(dLon / 2) * Math.sin(dLon / 2);
            const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
            const distanceMeters = R * c;
            if ((distanceMeters / timeSec) > 4.17) {
              lastAutoPointTimeRef.current = now;
              localStorage.setItem('search_last_auto_point_time', String(now));
              return;
            }
          }
        }

        const latStr = newLat.toFixed(5);
        const lngStr = newLng.toFixed(5);
        const payload = `${userId},${userNameRef.current},ST00,${latStr},${lngStr},${now},`;

        lastAutoPointTimeRef.current = now;
        localStorage.setItem('search_last_auto_point_time', String(now));

        // 72時間以内のローカル足跡リストにも追加 (オフライン時の自画面表示用)
        setMyPath(prev => {
          const filtered = prev.filter(p => p.timestamp && (now - p.timestamp) <= TRACK_RETENTION_MS);
          const updated = [...filtered, { id: `doc-${userId}-${now}`, lat: parseFloat(latStr), lng: parseFloat(lngStr), timestamp: now }];
          localStorage.setItem('search_my_path', JSON.stringify(updated));
          return updated;
        });

        await addToQueue(payload);
        await updateQueueCount();
        triggerSync(true);
      },
      (err) => {
        console.warn("Auto 10-min GPS single fetch failed:", err);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    );
  };

  // 捜索中の10分おき定期足跡ポイントタイマー (1分間隔で経過判定しスリープズレにも対応)
  useEffect(() => {
    if (!isSearching) return;
    const intervalId = setInterval(() => {
      if (Date.now() - lastAutoPointTimeRef.current >= AUTO_POINT_INTERVAL_MS) {
        recordAutoTrackPoint();
      }
    }, 60 * 1000);
    return () => clearInterval(intervalId);
  }, [isSearching]);

  // 画面スリープ復帰時（ユーザーが画面を点灯させた瞬間）に未確認指示・報告再生＆10分経過足跡の自動補填
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        if (notificationsEnabledRef.current) {
          if (pendingInstructionRef.current) {
            setActiveAlert(pendingInstructionRef.current);
            pendingInstructionRef.current = null;
          }
          if (pendingReportAlertRef.current) {
            const pendingReport = pendingReportAlertRef.current;
            playReportAlertSound(pendingReport.statusCode);
            setActiveReportAlert(pendingReport);
            pendingReportAlertRef.current = null;
          }
        }
        // スリープ中に10分以上経過していれば、画面点灯時に1点を自動記録して足跡を補填
        if (isSearchingRef.current && (Date.now() - lastAutoPointTimeRef.current) >= AUTO_POINT_INTERVAL_MS) {
          recordAutoTrackPoint();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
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
        setActiveAlert(null);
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
          await subscribeToWebPush({ role: 'leader', userId });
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

  // 1. 同期・キュー監視カスタムフック
  const {
    isOnline,
    networkStatus,
    queueCount,
    messagesList,
    updateQueueCount,
    loadLocalMessages,
    triggerSync
  } = useSyncQueue(userId, (newInstructionMsg) => {
    // 新着指示があった時のコールバック (通知ON時のみモーダル＋OS通知をトリガー)
    if (newInstructionMsg && notificationsEnabledRef.current) {
      setActiveAlert(newInstructionMsg);
      if (document.visibilityState !== 'visible') {
        pendingInstructionRef.current = newInstructionMsg;
      }
      // スマホがスリープ/画面オフ中であっても画面ロック上に通知バナー＋強力振動でお知らせ
      sendOSNotification("🚨 本部からの緊急指示", newInstructionMsg.text, {
        tag: `inst-${newInstructionMsg.id}`,
        vibrate: [1500, 200, 1500, 200, 1500, 200, 3000],
        data: { id: newInstructionMsg.id }
      });
    }
  });

  useEffect(() => {
    queueCountRef.current = queueCount;
  }, [queueCount]);

  // 自分の現在地確認用GPS（省電力化のため地図タブ表示中のみ起動し、青い丸表示のみに使用）
  useEffect(() => {
    if (activeTab !== 'map') return;
    if (!('geolocation' in navigator)) return;

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setCurrentPosition({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude
        });
      },
      (err) => console.warn("GPS watch error:", err),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [activeTab]);

  useEffect(() => {
    localStorage.setItem('search_member_name', userName);
  }, [userName]);

  // 捜索状態の永続化
  useEffect(() => {
    localStorage.setItem('search_is_searching', isSearching ? 'true' : 'false');
  }, [isSearching]);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 3000);
  };

  // 位置情報をFirestore送信（キュー経由）する共通関数
  const lastValidPosRef = useRef(null);

  // 位置情報をFirestore送信（キュー経由）する共通関数
  const sendPayload = (statusCode, includeMessage = false, isFirstStart = false) => {
    if (!('geolocation' in navigator)) {
      alert("GPS機能が利用できません。");
      return;
    }

    showToast("GPS取得・送信中...");

    // メッセージが有れば改行とカンマを除去、無ければ空文字
    const cleanMsg = includeMessage ? messageText.trim().replace(/,/g, '、').replace(/\n/g, ' ') : '';

    const executeSend = async (lat, lng) => {
      const reportTime = Date.now();
      const markerKind = statusCode === 'ST01' ? (isFirstStart ? 'START' : 'POINT') : '';
      const payload = markerKind
        ? `${userId},${userName},${statusCode},${lat},${lng},${reportTime},${cleanMsg},${markerKind}`
        : `${userId},${userName},${statusCode},${lat},${lng},${reportTime},${cleanMsg}`;
      
      await addToQueue(payload);
      await updateQueueCount();
      showToast("送信キューに保存しました");

      const uniqueId = `doc-${userId}-${reportTime}`;
      if (['ST02', 'ST03', 'ST04', 'ST05', 'ST06'].includes(statusCode) || (statusCode === 'ST01' && isFirstStart)) {
        // 初回の「捜索開始」は地図に「開始」ピンとして保存し、オフライン再起動後も即復元できるようにする
        setMyReports(prev => [...prev, { id: uniqueId, userId, lat: parseFloat(lat), lng: parseFloat(lng), statusCode, userName, timestamp: reportTime }]);
      } else if (statusCode === 'ST01') {
        // 2回目以降の現在地報告は従来通りローカル足跡(丸印)に保存する
        setMyPath(prev => {
          const filtered = prev.filter(p => p.timestamp && (reportTime - p.timestamp) <= TRACK_RETENTION_MS);
          const updated = [...filtered, { id: uniqueId, lat: parseFloat(lat), lng: parseFloat(lng), timestamp: reportTime }];
          localStorage.setItem('search_my_path', JSON.stringify(updated));
          return updated;
        });
      }

      if (includeMessage) {
        setMessageText(''); // メッセージ欄をクリア
      }
      triggerSync(true); // 高速送信トリガー
    };

    // 高速移動中（車移動等）のGPS取得タイムアウト対策: 応答速度優先で取得
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(5);
        const lng = pos.coords.longitude.toFixed(5);
        lastValidPosRef.current = { lat, lng };
        executeSend(lat, lng);
      },
      (err) => {
        console.warn("Geolocation fallback for high speed movement:", err);
        // 現在地、またはバックアップの直前有効位置、またはデフォルト位置を使用
        const fallbackPos = currentPosition || lastValidPosRef.current;
        const lat = fallbackPos ? Number(fallbackPos.lat).toFixed(5) : "32.95000";
        const lng = fallbackPos ? Number(fallbackPos.lng).toFixed(5) : "129.98000";
        executeSend(lat, lng);
      },
      { enableHighAccuracy: false, timeout: 3000, maximumAge: 10000 }
    );
  };

  // プロットマーカーの削除処理 (ローカル即時反映＋Firestore削除で本部および全団員端末と同期)
  const handleDeleteMyReport = async (markerId) => {
    setMyReports(prev => prev.filter(r => r.id !== markerId));
    try {
      await deleteDoc(doc(db, 'search_logs', markerId));
    } catch (e) {
      console.warn("Failed to delete report marker from Firestore:", e);
    }
  };

  // 手動での再送試行処理 (結果の画面通知付き)
  const handleManualRetry = async () => {
    if (isRetrying) return;
    playButtonSound('action');
    setIsRetrying(true);
    showToast("衛星・通信の疎通テスト中...");
    
    try {
      const res = await triggerSync(true);
      if (res && res.success) {
        if (res.count > 0) {
          showToast(`送信成功！(${res.count}件)`);
        } else {
          showToast("送信待ちデータはありません。");
        }
      } else {
        const reason = res?.error || "通信疎通なし (タイムアウト)";
        showToast(`再送未完了: ${reason}`);
      }
    } catch (e) {
      showToast("送信試行完了。データは安全に保護中。");
    } finally {
      setIsRetrying(false);
    }
  };

  // 巨大報告ボタン押下時の処理
  const handleReport = (template) => {
    unlockAudio(); // 音声をアンロック
    playButtonSound('action'); // 確認プッシュ音
    if (!userName) {
      alert("所属記入欄に捜索班又は分団名を入力してください。");
      return;
    }

    // 捜索開始前または終了後の非アクティブ状態で、各報告ボタン(ST02〜ST05)が押された場合はブロックする
    if (template.code !== 'ST01' && template.code !== 'ST06' && !isSearching) {
      alert("捜索開始ボタンを押してから報告してください。");
      return;
    }

    const isFirstStart = template.code === 'ST01' && !isSearching;

    // 捜索状態の制御 (報告ピン・足跡ドットは終了後も72時間保持する)
    if (template.code === 'ST01') {
      if (!isSearching) {
        const now = Date.now();
        setIsSearching(true);
        // 最新のセッション開始時刻と足跡基準時刻を保存 (10分後に最初の自動足跡を記録)
        localStorage.setItem('search_session_start_time', now.toString());
        lastAutoPointTimeRef.current = now;
        localStorage.setItem('search_last_auto_point_time', String(now));
      }
    } else if (template.code === 'ST06') {
      setIsSearching(false);
      setActiveAlert(null); // 指示アラート表示を即座に完全解除
    }

    // 初回・または通常の個別ステータス送信 (手動タップのため includeMessage=true)
    sendPayload(template.code, true, isFirstStart);
  };

  return (
    <div 
      onClick={unlockAudio}
      onTouchStart={unlockAudio}
      className="fixed inset-0 flex flex-col h-[100dvh] w-full bg-gray-950 text-white overflow-hidden z-0"
    >
      {/* 警告モーダル */}
      <NotificationManager 
        activeAlert={activeAlert} 
        onClear={() => {
          setActiveAlert(null);
          // スクロール位置のリセット
          window.scrollTo(0, 0);
        }} 
      />

      {/* 他班からの報告・メッセージポップアップモーダル */}
      <ReportAlertModal
        alert={activeReportAlert}
        onClose={() => {
          playButtonSound('ui');
          setActiveReportAlert(null);
        }}
        onLocate={(alert) => {
          playButtonSound('ui');
          setMapCenterTarget({ lat: alert.lat, lng: alert.lng, zoom: 16, time: Date.now() });
          setActiveTab('map');
          setActiveReportAlert(null);
        }}
      />

      {/* 統一ヘッダー情報 */}
      <AppHeader
        networkStatusOverride={networkStatus}
        centerContent={
          <>
            <button
              type="button"
              onClick={() => {
                playButtonSound('ui');
                setActiveTab('report');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-black inline-flex items-center gap-1.5 transition-all cursor-pointer relative ${
                activeTab === 'report'
                  ? 'bg-white text-[#1e3a8a] shadow-sm'
                  : 'text-white/85 hover:text-white hover:bg-white/10'
              }`}
            >
              <Play size={14} />
              活動報告
            </button>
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
                setActiveTab('messages');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-black inline-flex items-center gap-1.5 transition-all cursor-pointer relative ${
                activeTab === 'messages'
                  ? 'bg-white text-[#1e3a8a] shadow-sm'
                  : 'text-white/85 hover:text-white hover:bg-white/10'
              }`}
            >
              <Mail size={14} />
              指示履歴
              {messagesList.some(m => !m.read) && (
                <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                playButtonSound('ui');
                setActiveTab('queue');
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-black inline-flex items-center gap-1.5 transition-all cursor-pointer relative ${
                activeTab === 'queue'
                  ? 'bg-white text-[#1e3a8a] shadow-sm'
                  : 'text-white/85 hover:text-white hover:bg-white/10'
              }`}
            >
              <Send size={14} />
              送信待ち
              {queueCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-rescue-500 text-white text-[10px] font-black leading-none">
                  {queueCount}
                </span>
              )}
            </button>
          </>
        }
        rightContent={
          <>
            <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-black bg-black/30 border border-white/20 text-blue-100 whitespace-nowrap">
              リーダー用（報告・操作）
            </span>
            <span className="hidden md:inline-flex items-center px-2 py-1 rounded-lg bg-black/30 border border-white/15 text-[11px] font-mono font-bold text-white/90 whitespace-nowrap">
              ID: {userId}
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
                title="選択画面に戻る"
              >
                <LogOut size={15} className="rotate-180" />
                <span className="hidden md:inline">戻る</span>
              </button>
            )}
          </>
        }
        bottomContent={
          <div className="bg-gray-900 border-b border-gray-800 px-3 md:px-5 py-2 space-y-2">
            {/* スマホ用ステータス行 */}
            <div className="flex md:hidden items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-blue-950 text-blue-300 border border-blue-500/40 truncate">
                  リーダー用（報告・操作）
                </span>
                <span className="text-[11px] font-mono font-bold px-2 py-0.5 bg-gray-800 rounded text-gray-300 shrink-0">
                  ID: {userId}
                </span>
              </div>
              <button
                type="button"
                disabled={isTogglingNotif}
                onClick={handleToggleNotifications}
                title={notificationsEnabled ? '通知をOFFにする' : '通知をONにする'}
                className={`px-2.5 py-1 rounded-full text-[10px] font-black border transition-all active:scale-95 disabled:opacity-50 shrink-0 ${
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
                  onClick={async () => {
                    playButtonSound('ui');
                    const res = await requestNotificationPermission();
                    setNotifPermission(res);
                    if (res === 'granted') {
                      subscribeToWebPush({ role: 'leader', userId });
                    }
                  }}
                  className="py-1 px-2.5 bg-yellow-400 hover:bg-yellow-500 active:scale-95 text-black text-[10px] font-black rounded-lg shrink-0 transition-all shadow"
                >
                  通知を許可する
                </button>
              </div>
            )}

            {/* 所属記入欄 ＆ 本部への伝達事項入力欄 */}
            <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3">
              {/* 団員名入力 */}
              <div className="flex items-center gap-2 md:w-72 shrink-0">
                <span className="text-xs text-gray-400 font-bold whitespace-nowrap">所属記入:</span>
                <input 
                  type="text"
                  value={userName}
                  onChange={(e) => setUserName(e.target.value)}
                  placeholder="捜索班又は分団名　例：1班または15分団"
                  className="flex-1 text-sm bg-gray-950 border border-gray-800 rounded-lg px-3 py-1 font-bold focus:outline-none focus:border-rescue-500 text-white"
                />
              </div>

              {/* 本部への伝達事項 (残り日本語文字数表示＆送信ボタン付き) */}
              <div className="relative flex-1 flex items-center gap-2">
                <span className="text-xs text-gray-400 font-bold whitespace-nowrap">伝達事項:</span>
                <div className={`flex-1 flex items-center gap-1.5 bg-gray-950 border rounded-lg pl-3 pr-2 py-1 ${isSearching ? 'border-gray-800 focus-within:border-rescue-500' : 'border-gray-900 opacity-60'}`}>
                  <input 
                    type="text"
                    value={messageText}
                    disabled={!isSearching}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (getByteLength(val) <= 90) {
                        setMessageText(val);
                      }
                    }}
                    placeholder={isSearching ? "伝達テキスト (任意)　例:倒木あり通行不可" : "捜索開始後に伝達事項を送信できます"}
                    className="flex-1 text-sm bg-transparent border-none outline-none text-white font-bold disabled:cursor-not-allowed disabled:text-gray-650"
                  />
                  {isSearching && (
                    <span className={`text-[9px] font-mono font-bold shrink-0 ${Math.floor((90 - getByteLength(messageText)) / 3) <= 5 ? 'text-red-500 animate-pulse' : 'text-gray-500'}`}>
                      残り {Math.floor((90 - getByteLength(messageText)) / 3)}文字
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={!isSearching || !messageText.trim()}
                    onClick={() => {
                      if (!messageText.trim()) return;
                      playButtonSound('action');
                      // 捜索中のみ送信可能（isSearchingは常にtrue）
                      sendPayload('ST01', true);
                    }}
                    className="p-1.5 bg-rescue-500 hover:bg-rescue-600 active:scale-95 text-white rounded-md transition-all shadow-md shrink-0 flex items-center justify-center cursor-pointer disabled:bg-gray-800 disabled:text-gray-600 disabled:cursor-not-allowed disabled:scale-100 disabled:shadow-none"
                    title="伝達事項を即時送信"
                  >
                    <Send size={12} />
                  </button>
                </div>
              </div>
            </div>
          </div>
        }
      />

      {/* メメインコンテンツエリア */}
      <main className="flex-1 relative overflow-hidden">
        
        {/* トースト表示 */}
        {toastMessage && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-40 bg-rescue-600 text-white text-xs font-black px-4 py-2.5 rounded-full shadow-lg flex items-center gap-2 animate-bounce">
            <RefreshCw size={12} className="animate-spin" /> {toastMessage}
          </div>
        )}

        {/* タブ1: 活動報告 */}
        {activeTab === 'report' && (
          <div className="h-full p-3 grid grid-cols-2 gap-2.5 overflow-y-auto">
            {REPORT_TEMPLATES.map((tmpl) => {
              let displayText = tmpl.text;
              let displayColor = tmpl.color;
              let isSubmittingText = `TAP TO SEND (${tmpl.code})`;

              if (tmpl.code === 'ST01') {
                if (isSearching) {
                  displayText = '現在地報告(ボタンを押して下さい)';
                  // 点滅アニメーション animate-pulse を付与し、かつアクティブ状態のボーダーを設定
                  displayColor = 'bg-blue-600 animate-pulse border-2 border-white shadow-[0_0_15px_rgba(37,99,235,0.7)]';
                  isSubmittingText = 'TAP TO REPORT';
                }
              }

              return (
                <button
                  key={tmpl.code}
                  onClick={() => handleReport(tmpl)}
                  className={`${displayColor} btn-active-scale rounded-xl flex flex-col justify-center items-center py-4 px-2 text-center shadow-lg transition-transform`}
                >
                  <span className="text-base sm:text-lg font-black leading-tight">{displayText}</span>
                  <span className="text-[9px] opacity-60 font-mono mt-0.5 uppercase">{isSubmittingText}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* タブ2: オフライン地図 */}
        {activeTab === 'map' && (() => {
          // 同期済み72時間足跡ドットに、自分のローカル足跡点（捜索開始点・10分おき点）を統合してオフライン再起動時も欠損を防ぐ
          const nowMs = Date.now();
          const mergedMemberTracks = memberTracks.map(t => ({
            ...t,
            points: [...(t.points || [])]
          }));
          if (myPath.length > 0) {
            const serverMyTrack = mergedMemberTracks.find(t => t.userId === userId);
            const validLocalPath = myPath.filter(p => {
              if (!p.timestamp || (nowMs - p.timestamp) > TRACK_RETENTION_MS) return false;
              // サーバー実同期済みかつ送信キュー空で、15秒以上前の点なのにサーバー側に自分の足跡が無い場合は本部一括削除済みとみなす
              if (hasServerSynced && queueCount === 0 && !serverMyTrack && (nowMs - p.timestamp) > 15000) {
                return false;
              }
              return true;
            });
            if (validLocalPath.length > 0) {
              const myTrackIndex = mergedMemberTracks.findIndex(t => t.userId === userId);
              if (myTrackIndex > -1) {
                const existingTs = new Set(mergedMemberTracks[myTrackIndex].points.map(p => p.timestamp));
                validLocalPath.forEach(p => {
                  if (!existingTs.has(p.timestamp)) {
                    mergedMemberTracks[myTrackIndex].points.push(p);
                  }
                });
              } else {
                mergedMemberTracks.push({
                  userId,
                  userName: userName || '自分',
                  isActive: isSearching,
                  latestPoint: validLocalPath[validLocalPath.length - 1],
                  points: validLocalPath
                });
              }
            }
          }

          // 本部で削除されたピンを判定するため、Firestore上のアクティブドキュメントIDセットを作成
          const firestoreIds = new Set(sharedDangerMarkers.map(s => s.id));

          // 自分が送信したローカルピンのうち、72時間経過（危険箇所除く）を除外。
          // 本部削除済み判定は「サーバー実同期完了・送信キュー空・作成から15秒超」の場合のみ実行し、オフライン／衛星再起動時の誤消去を防止する
          const validMyReports = myReports.filter(r => {
            if (r.statusCode !== 'ST05' && r.timestamp && (nowMs - r.timestamp) > 72 * 60 * 60 * 1000) {
              return false;
            }
            if (
              hasServerSynced &&
              queueCount === 0 &&
              r.id &&
              r.id.startsWith('doc-') &&
              (!r.timestamp || (nowMs - r.timestamp) > 15000)
            ) {
              return firestoreIds.has(r.id);
            }
            return true;
          });

          const mergedMarkers = [...validMyReports];
          sharedDangerMarkers.forEach(shared => {
            if (!mergedMarkers.some(m => m.id === shared.id)) {
              mergedMarkers.push(shared);
            }
          });

          return (
            <div className="w-full h-full">
              <OfflineMap 
                currentPosition={currentPosition} 
                memberTracks={mergedMemberTracks} 
                reportMarkers={mergedMarkers} 
                onDeleteMarker={handleDeleteMyReport} 
                centerTarget={mapCenterTarget}
                onButtonPress={() => playButtonSound('ui')}
              />
            </div>
          );
        })()}

        {/* タブ3: 指示・着信履歴 */}
        {activeTab === 'messages' && (() => {
          // 本部から届いた全指示メッセージを表示
          const activeMsgs = messagesList;

          return (
            <div className="h-full p-4 overflow-y-auto space-y-3">
              <h2 className="text-xs font-black text-gray-500 tracking-wider uppercase mb-2">本部指令履歴</h2>
              {activeMsgs.length === 0 ? (
                <div className="text-center py-12 text-gray-600">
                  <Mail size={36} className="mx-auto mb-2 opacity-35" />
                  <p className="text-xs">受信履歴はありません</p>
                </div>
              ) : (
                activeMsgs.map((msg) => (
                  <div 
                    key={msg.id} 
                    className={`p-4 rounded-xl border flex gap-3 ${msg.read ? 'bg-gray-900/40 border-gray-800/80 text-gray-400' : 'bg-red-950/20 border-red-900/50 text-white'}`}
                  >
                    <div className="flex-1 space-y-1">
                      <p className="text-sm font-black">{msg.text}</p>
                      <p className="text-[9px] font-mono opacity-50">
                        {new Date(msg.timestamp).toLocaleString()}
                      </p>
                    </div>
                    {!msg.read && (
                      <span className="w-2.5 h-2.5 rounded-full bg-red-500 self-center animate-pulse" />
                    )}
                  </div>
                ))
              )}
            </div>
          );
        })()}

        {/* タブ4: 送信ステータス */}
        {activeTab === 'queue' && (
          <div className="h-full p-4 overflow-y-auto space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-xs font-black text-gray-500 tracking-wider uppercase">送信保留データ</h2>
              <button 
                onClick={handleManualRetry}
                disabled={isRetrying}
                className="py-1.5 px-3 bg-rescue-500 hover:bg-rescue-600 disabled:opacity-50 active:scale-95 text-white text-[10px] font-black rounded-lg transition-all flex items-center gap-1.5 shadow-md"
              >
                <RefreshCw size={12} className={isRetrying ? "animate-spin" : ""} />
                {isRetrying ? "通信試行中..." : "手動再試行"}
              </button>
            </div>
            
            {queueCount === 0 ? (
              <div className="bg-emerald-950/20 border border-emerald-900/40 p-6 rounded-2xl text-center space-y-2">
                <CheckCircle size={32} className="text-emerald-500 mx-auto" />
                <h3 className="text-sm font-black text-emerald-400">保留データなし</h3>
                <p className="text-[10px] text-gray-500">すべての活動報告が正常に送信されました。</p>
              </div>
            ) : (
              <div className="bg-yellow-950/20 border border-yellow-900/40 p-6 rounded-2xl text-center space-y-3">
                <AlertTriangle size={32} className="text-yellow-500 mx-auto animate-pulse" />
                <div>
                  <h3 className="text-sm font-black text-yellow-400">{queueCount} 件の送信待ちデータ（全自動再試行中）</h3>
                  <p className="text-[10px] text-gray-400 mt-1 leading-relaxed">
                    バックグラウンドで<strong className="text-emerald-400 font-bold">「3秒間隔」</strong>で全自動再送を行っています。<br/>
                    手動ボタンを押さずにスマホを保持しているだけで、空が開けて衛星や電波が一瞬通じた瞬間に100%全自動で送信が完了します。
                  </p>
                </div>

                <div className="text-[9px] text-gray-400 bg-gray-900/80 p-3 rounded-xl border border-gray-800 text-left font-medium leading-relaxed space-y-1">
                  <span className="text-white font-bold block">💡 衛星接続アイコン（アンテナ表示）について:</span>
                  <p>
                    スマートフォンの画面上に衛星マークが表示されていても、電波が微弱な場合や緊急通報（SOS）専用接続の場合は、アプリからのデータ通信パケットが届かないことがあります。
                  </p>
                  <p className="text-rescue-400 font-bold">
                    ※通信が通らない間も、入力した報告データはスマホ内に安全に自動保護されており、消えることはありません。
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

      </main>

      {/* フッターナビゲーション（スマホ表示のみ） */}
      <footer className="md:hidden bg-gray-900 border-t border-gray-800 grid grid-cols-4 text-center z-10">
        <button 
          onClick={() => {
            playButtonSound('ui');
            setActiveTab('report');
          }}
          className={`py-4 flex flex-col items-center gap-1 font-black transition-all ${activeTab === 'report' ? 'text-rescue-500 bg-gray-950' : 'text-gray-400'}`}
        >
          <Play size={18} />
          <span className="text-[9px]">活動報告</span>
        </button>
        <button 
          onClick={() => {
            playButtonSound('ui');
            setActiveTab('map');
          }}
          className={`py-4 flex flex-col items-center gap-1 font-black transition-all ${activeTab === 'map' ? 'text-rescue-500 bg-gray-950' : 'text-gray-400'}`}
        >
          <MapPin size={18} />
          <span className="text-[9px]">地図</span>
        </button>
        <button 
          onClick={() => {
            playButtonSound('ui');
            setActiveTab('messages');
          }}
          className={`py-4 flex flex-col items-center gap-1 font-black transition-all relative ${activeTab === 'messages' ? 'text-rescue-500 bg-gray-950' : 'text-gray-400'}`}
        >
          <Mail size={18} />
          <span className="text-[9px]">指示履歴</span>
          {messagesList.some(m => !m.read) && (
            <span className="absolute top-3 right-8 w-2 h-2 rounded-full bg-red-500 animate-ping" />
          )}
        </button>
        <button 
          onClick={() => {
            playButtonSound('ui');
            setActiveTab('queue');
          }}
          className={`py-4 flex flex-col items-center gap-1 font-black transition-all relative ${activeTab === 'queue' ? 'text-rescue-500 bg-gray-950' : 'text-gray-400'}`}
        >
          <Send size={18} />
          <span className="text-[9px]">送信待ち</span>
          {queueCount > 0 && (
            <span className="absolute top-2 right-6 px-1.5 py-0.5 rounded-full bg-rescue-500 text-white text-[8px] font-bold">
              {queueCount}
            </span>
          )}
        </button>
      </footer>
    </div>
  );
}
