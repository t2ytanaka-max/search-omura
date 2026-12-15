import { useState, useEffect, useRef } from 'react';
import { collection, addDoc, query, onSnapshot, orderBy, limit, serverTimestamp, setDoc, doc } from 'firebase/firestore';
import { db } from '../lib/firebase';
import { getQueue, removeFromQueue, addMessage, getMessages, clearOldMessages, clearMessages, deleteMessage } from '../lib/db';
import { triggerServerPush } from '../lib/pushSubscription';
import { STATUS_NAME_MAP } from '../lib/audio';

export const useSyncQueue = (userId, onNewInstruction) => {
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  // 3段階通信ステータス: 'online' (モバデータ/Wi-Fi) | 'satellite' (衛星通信のみ) | 'offline' (完全圏外)
  const [networkStatus, setNetworkStatus] = useState(() => {
    return navigator.onLine ? 'online' : 'offline';
  });
  const [queueCount, setQueueCount] = useState(0);
  const [messagesList, setMessagesList] = useState([]);
  const isSyncingRef = useRef(false);

  // 1. ネットワーク状況の監視
  useEffect(() => {
    const handleOnline = () => {
      setNetworkStatus('online');
      setIsOnline(true);
      triggerSync();
    };
    const handleOffline = () => {
      setNetworkStatus(prev => (prev === 'satellite' ? 'satellite' : 'offline'));
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    // 初回読み込み時にキュー件数を確認
    updateQueueCount();
    loadLocalMessages();

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const updateQueueCount = async () => {
    const q = await getQueue();
    setQueueCount(q.length);
  };

  const loadLocalMessages = async () => {
    try {
      await clearOldMessages(); // 12時間経過した古い履歴を自動消去
    } catch (e) {
      console.warn("Failed to clear old messages:", e);
    }
    const msgs = await getMessages();
    setMessagesList(msgs);
  };

  // 2. 衛星通信・実効パケット疎通のアクティブ探知 (Carrier Satellite Whitelist Probe)
  const checkRealConnectivity = async () => {
    if (navigator.onLine) {
      setNetworkStatus('online');
      setIsOnline(true);
      return true;
    }

    // 地上波圏外 (navigator.onLine === false) の場合、
    // キャリアの衛星通信ホワイトリスト通過ドメイン (Google / Maps インフラ) に対する Image Probe で疎通を高速検知
    try {
      const probeResult = await new Promise((resolve) => {
        const img = new Image();
        const timer = setTimeout(() => resolve(false), 3500);
        img.onload = () => { clearTimeout(timer); resolve(true); };
        // キャリアの衛星ゲートウェイを通過してパケットが届いた場合は onerror であってもソケット導通成功！
        img.onerror = () => { clearTimeout(timer); resolve(true); };
        img.src = `https://maps.gstatic.com/tactile/location/popup-marker-2x.png?_t=${Date.now()}`;
      });

      if (probeResult) {
        setNetworkStatus('satellite');
        setIsOnline(true);
        return true;
      }
    } catch (e) {
      // 無視して次のフォールバックへ
    }

    // HTTP fetch での二重探知フォールバック
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 3500);
      
      await fetch('https://www.google.com/generate_204', {
        mode: 'no-cors',
        cache: 'no-store',
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      setNetworkStatus('satellite');
      setIsOnline(true);
      return true;
    } catch (e) {
      setNetworkStatus('offline');
      setIsOnline(false);
      return false;
    }
  };

  // 3. キューの送信ロジック (force = true の場合は navigator.onLine を無視して強制試行)
  const triggerSync = async (force = false) => {
    if (isSyncingRef.current) return { success: false, count: 0, reason: 'already_syncing' };
    
    // 事前に実効疎通テストを実施してステータスバッジを更新
    const hasConnectivity = await checkRealConnectivity();
    if (!force && !hasConnectivity) return { success: false, count: 0, reason: 'offline_skipped' };
    
    isSyncingRef.current = true;
    let sentCount = 0;
    let lastError = null;

    try {
      let queue = await getQueue();
      if (queue.length === 0) {
        return { success: true, count: 0 };
      }

      while (queue.length > 0) {
        const item = queue[0];
        
        // 重複送信防止 & 他端末とのコンフリクト防止のため、payload (userId, timestamp) から世界で1つの固有ドキュメントIDを生成
        const payloadParts = item.data ? item.data.split(',') : [];
        const uId = payloadParts[0] || userId || 'user';
        const ts = payloadParts[5] || Date.now();
        const docId = `doc-${uId}-${ts}`;

        // 衛星通信・高レイテンシ環境対応: 3.5秒の速やかな応答タイムアウト
        const timeoutPromise = new Promise((resolve) =>
          setTimeout(() => resolve('timeout_optimistic'), 3500)
        );

        // 送信要求を発行 (サーバー側は setDoc により同一 docId で冪等上書き更新)
        const sendPromise = setDoc(doc(db, 'search_logs', docId), {
          payload: item.data,
          timestamp: serverTimestamp()
        }).then(() => {
          // 10分おき足跡(ST00)以外の手動報告・メッセージはサーバープッシュ通知もトリガー
          const uName = payloadParts[1] || '団員';
          const stCode = payloadParts[2] || '';
          const message = payloadParts[6] || '';
          if (stCode && stCode !== 'ST00') {
            const statusLabel = STATUS_NAME_MAP[stCode] || '活動報告';
            triggerServerPush({
              type: 'report',
              senderUserId: uId,
              statusCode: stCode,
              title: `🚨 活動報告: ${uName} (${statusLabel})`,
              body: message ? `「${message}」` : `${uName}より【${statusLabel}】が届きました。`,
              url: '/',
              tag: `report-${docId}`
            });
          }
          return 'success';
        }).catch((err) => {
          console.warn("setDoc send error:", err);
          return 'error';
        });

        // 応答またはタイムアウトのいずれか早い方でローカルキューを進める (詰まり防止)
        const result = await Promise.race([sendPromise, timeoutPromise]);

        // 送信要求を通過させたため、ローカルキューから該当アイテムを即座に解除して次へ
        if (item.id !== undefined && item.id !== null) {
          await removeFromQueue(item.id);
        }
        sentCount++;
        
        // 1件でも送信処理したら「衛星接続中(satellite)」または「オンライン(online)」へ即座に確定昇格！
        if (navigator.onLine) {
          setNetworkStatus('online');
        } else {
          setNetworkStatus('satellite');
        }
        setIsOnline(true);
        
        // キュー情報を更新して次のアイテムへ
        queue = await getQueue();
        setQueueCount(queue.length);
      }
      return { success: true, count: sentCount };
    } catch (error) {
      console.warn("Queue sync failed (likely offline or weak signal):", error);
      lastError = error?.message || "通信疎通エラー";
      setNetworkStatus('offline');
      setIsOnline(false);
      return { success: false, count: sentCount, error: lastError };
    } finally {
      isSyncingRef.current = false;
      updateQueueCount();
    }
  };

  // 定期的な送信確認及びネットワーク疎通監視 (地上波圏外時は5秒おきに実効疎通探知)
  useEffect(() => {
    let timerId = null;

    const checkAndSync = async () => {
      try {
        // 実効パケット疎通チェックを実行 (必要に応じてステータスバッジを'satellite'へ昇格)
        const isConnected = await checkRealConnectivity();
        
        const queue = await getQueue();
        if (queue.length > 0) {
          await triggerSync(true);
          scheduleNextCheck(3000);
        } else {
          if (isConnected) {
            await triggerSync(false);
          }
          scheduleNextCheck(isConnected ? 15000 : 5000);
        }
      } catch (e) {
        scheduleNextCheck(5000);
      }
    };

    const scheduleNextCheck = (delayMs) => {
      if (timerId) clearTimeout(timerId);
      timerId = setTimeout(checkAndSync, delayMs);
    };

    // 初期実行
    checkAndSync();

    // OSやブラウザのオンライン/オフライン変化イベント
    const handleOnline = () => checkAndSync();
    const handleOffline = () => checkAndSync();

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      if (timerId) clearTimeout(timerId);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // 3. 本部からのメッセージ指示をリアルタイム監視 (オンライン時のみ)
  const isFirstLoadRef = useRef(true);
  const appStartTimeRef = useRef(Date.now());

  useEffect(() => {
    if (!userId) return;

    const q = query(
      collection(db, 'instructions'),
      orderBy('timestamp', 'desc'),
      limit(20)
    );

    const unsubscribe = onSnapshot(q, { includeMetadataChanges: true }, async (snapshot) => {
      const isFromCache = Boolean(snapshot.metadata?.fromCache);
      const hasPendingWrites = Boolean(snapshot.metadata?.hasPendingWrites);

      // 初回スナップショットかどうかを判定
      const isInitialLoad = isFirstLoadRef.current;
      // 2回目以降の通信のためにフラグを更新
      isFirstLoadRef.current = false;

      // 本部で指示が一括削除された場合 (サーバー確定またはローカル削除反映時のみ全クリア)
      if (snapshot.empty) {
        if (!isFromCache || hasPendingWrites) {
          await clearMessages();
          setMessagesList([]); // 団員スマホの画面表示を即座に空クリア
        }
        return;
      }

      const docChanges = snapshot.docChanges();
      let hasNew = false;
      let shouldAlert = false;
      let latestAlertMsg = null;
      const localMsgs = await getMessages();
      const localIds = new Set(localMsgs.map(m => m.id));

      for (const change of docChanges) {
        if (change.type === 'added') {
          const data = change.doc.data();
          const docId = change.doc.id;
          const msgTimestamp = data.timestamp?.toMillis() || Date.now();

          // 特定のメンバー宛て、または全体（all）宛て
          if (data.target === 'all' || data.target === userId) {
            if (!localIds.has(docId)) {
              // 初回ロード時、またはアプリ起動時間より古い過去の指示は「既読」としてローカルに保存し、アラームは鳴らさない
              const isPastMessage = isInitialLoad || msgTimestamp < appStartTimeRef.current;
              
              const newMsg = {
                id: docId,
                text: data.text,
                timestamp: msgTimestamp,
                read: isPastMessage ? true : false // 過去のものは既読にする
              };
              await addMessage(newMsg);
              hasNew = true;

              if (!isPastMessage && !newMsg.read) {
                shouldAlert = true; // 本当の新着未読メッセージのみアラームをトリガー
                latestAlertMsg = newMsg;
              }
            }
          }
        } else if (change.type === 'removed') {
          // 本部で削除された個別ドキュメントをローカルDBからも削除
          try {
            await deleteMessage(change.doc.id);
            hasNew = true;
          } catch (e) {
            console.warn("Failed to remove message from local DB:", e);
          }
        }
      }

      if (hasNew) {
        await loadLocalMessages();
        if (shouldAlert && onNewInstruction && latestAlertMsg) {
          onNewInstruction(latestAlertMsg);
        }
      }
    });

    // 3.1 本部からの「指示一括削除シグナル」をリアルタイム監視 (シグナル基準時刻以前の指示を即座に削除)
    const controlUnsub = onSnapshot(
      doc(db, 'system_control', 'instructions'),
      { includeMetadataChanges: true },
      async (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          if (data.clearedAt) {
            try {
              const localMsgs = await getMessages();
              const targets = localMsgs.filter((m) => !m.timestamp || m.timestamp <= data.clearedAt);
              await Promise.all(targets.map((m) => deleteMessage(m.id)));
              await loadLocalMessages();
            } catch (e) {
              console.warn("Failed to clear messages on signal:", e);
            }
          }
        }
      },
      (err) => console.warn("Control listener error:", err)
    );

    return () => {
      unsubscribe();
      controlUnsub();
    };
  }, [userId, onNewInstruction]);

  return {
    isOnline,
    networkStatus,
    queueCount,
    messagesList,
    updateQueueCount,
    loadLocalMessages,
    triggerSync
  };
};
