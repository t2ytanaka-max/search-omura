import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { Download, Trash2, Crosshair } from 'lucide-react';
import { getDB, cacheTile, getCachedTile, clearTileCache, getCachedTilesCount } from '../lib/db';

// 緯度経度からタイル座標への変換
function lon2tile(lon, zoom) {
  return Math.floor((lon + 180) / 360 * Math.pow(2, zoom));
}
function lat2tile(lat, zoom) {
  return Math.floor((1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * Math.pow(2, zoom));
}

// 大村市・鹿島市・諫早市・嬉野市・太良町に跨る「多良岳山系全域」の広域範囲設定
const OMURA_BOUNDS = {
  minLon: 129.80, // 西：大村湾・大村市街地
  maxLon: 130.22, // 東：鹿島市・太良町・有明海沿岸
  minLat: 32.78,  // 南：諫早市・高来町
  maxLat: 33.12   // 北：嬉野市・鹿島北部（経ヶ岳北面）
};

const getMemberColor = (userIdOrName) => {
  const colors = [
    '#EF4444', // 赤
    '#3B82F6', // 青
    '#10B981', // エメラルド
    '#F97316', // オレンジ
    '#EC4899', // ピンク
    '#06B6D4', // シアン
    '#D97706', // 琥珀/アンバー
    '#8B5CF6'  // パープル
  ];
  let hash = 0;
  const str = userIdOrName || '';
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % colors.length;
  return colors[index];
};

const MEMBER_SHAPES = [
  {
    name: 'circle',
    render: (fill, stroke, sw) => `<circle cx="24" cy="24" r="20" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />`,
    textY: 25
  },
  {
    name: 'square',
    render: (fill, stroke, sw) => `<rect x="5" y="5" width="38" height="38" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />`,
    textY: 25
  },
  {
    name: 'diamond',
    render: (fill, stroke, sw) => `<polygon points="24,2 46,24 24,46 2,24" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" />`,
    textY: 25
  },
  {
    name: 'triangle',
    render: (fill, stroke, sw) => `<polygon points="24,3 46,43 2,43" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" />`,
    textY: 31
  },
  {
    name: 'hexagon',
    render: (fill, stroke, sw) => `<polygon points="24,2 44,13 44,35 24,46 4,35 4,13" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" />`,
    textY: 25
  },
  {
    name: 'pentagon',
    render: (fill, stroke, sw) => `<polygon points="24,2 46,18 38,44 10,44 2,18" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" />`,
    textY: 27
  },
  {
    name: 'star',
    render: (fill, stroke, sw) => `<polygon points="24,2 30,17 46,18 34,28 38,44 24,35 10,44 14,28 2,18 18,17" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" />`,
    textY: 27
  },
  {
    name: 'shield',
    render: (fill, stroke, sw) => `<polygon points="6,4 42,4 42,26 24,46 6,26" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" />`,
    textY: 22
  }
];

const getMemberShape = (userIdOrName) => {
  let hash = 0;
  const str = userIdOrName || '';
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % MEMBER_SHAPES.length;
  return MEMBER_SHAPES[index];
};

const MARKER_STYLE_MAP = {
  'ST01': { text: '捜索開始', shortText: '開始', fill: '#2563EB', stroke: '#FFFFFF', textColor: '#FFFFFF', pulse: false },
  'ST02': { text: '異状なし', shortText: '無事', fill: '#059669', stroke: '#FFFFFF', textColor: '#FFFFFF', pulse: false },
  'ST03': { text: '要救助者発見', shortText: '発見', fill: '#FACC15', stroke: '#111827', textColor: '#111827', pulse: false },
  'ST04': { text: '救助要請', shortText: '要請', fill: '#DC2626', stroke: '#FFFFFF', textColor: '#FFFFFF', pulse: true },
  'ST05': { text: '危険箇所', shortText: '危険', fill: '#9333EA', stroke: '#FFFFFF', textColor: '#FFFFFF', pulse: false },
  'ST06': { text: '活動終了', shortText: '終了', fill: '#4B5563', stroke: '#FFFFFF', textColor: '#FFFFFF', pulse: false }
};

export default function OfflineMap({ currentPosition, memberTracks = [], reportMarkers = [], onDeleteMarker, centerTarget, onButtonPress }) {
  const mapContainer = useRef(null);
  const map = useRef(null);
  const marker = useRef(null);
  const [cachedCount, setCachedCount] = useState(() => {
    const saved = localStorage.getItem('search_cached_tile_count');
    return saved ? parseInt(saved, 10) : 0;
  });
  const [cachedTilesMap, setCachedTilesMap] = useState(new Map()); // メモリ上のタイルキャッシュ
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState({ current: 0, total: 0 });
  const [isStyleLoaded, setIsStyleLoaded] = useState(false); // 地図読み込み完了フラグ
  const renderedUserIdsRef = useRef([]); // 前回描画したユーザーIDの記録（クリーンアップ用）
  const renderedReportMarkersRef = useRef([]); // 描画した報告マーカーの記録 (消去用)
  const lastLocateTimeRef = useRef(0); // 「地図で位置を確認」押下直後の現在地自動引き戻し防止用
  const hasCenteredOnSelfRef = useRef(false); // 初回現在地自動センタリング済みフラグ

  // 1. 起動時に IndexedDB のタイルデータをすべてメモリ（State）にロードする
  // これにより transformRequest 内で「同期的」に ObjectURL を返せるようになり、MapLibreがクラッシュしません
  const loadTilesToMemory = async () => {
    try {
      const db = await getDB();
      const allTiles = await db.getAll('tiles');
      const tileMap = new Map();
      allTiles.forEach(tile => {
        tileMap.set(tile.id, tile.blob);
      });
      setCachedTilesMap(tileMap);
      setCachedCount(tileMap.size);
      
      // 読み込み時差を解消するため、最新カウントをlocalStorageに即同期
      localStorage.setItem('search_cached_tile_count', tileMap.size.toString());
    } catch (e) {
      console.error("Failed to load tiles to memory:", e);
    }
  };

  useEffect(() => {
    loadTilesToMemory();
  }, []);

  // 2. 地図の初期化
  useEffect(() => {
    if (map.current) return;

    const hasCenterTarget = centerTarget && typeof centerTarget.lat === 'number' && typeof centerTarget.lng === 'number';
    const initialCenter = hasCenterTarget
      ? [centerTarget.lng, centerTarget.lat]
      : (currentPosition ? [currentPosition.lng, currentPosition.lat] : [129.96, 32.90]);
    const initialZoom = hasCenterTarget ? (centerTarget.zoom || 16) : 13;

    // 同期処理のみの transformRequest
    const transformRequest = (url, resourceType) => {
      if (resourceType === 'Tile' && url.includes('cyberjapandata.gsi.go.jp')) {
        const tileMatch = url.match(/\/(\d+)\/(\d+)\/(\d+)\.png/);
        if (tileMatch) {
          const tileId = `${tileMatch[1]}-${tileMatch[2]}-${tileMatch[3]}`;
          
          // メモリ上にキャッシュがあれば、同期的に即座に返す (CORS回避・完全オフライン対応)
          if (cachedTilesMap.has(tileId)) {
            const blob = cachedTilesMap.get(tileId);
            return { url: URL.createObjectURL(blob) };
          }
        }
      }
      return { url };
    };

    map.current = new maplibregl.Map({
      container: mapContainer.current,
      style: {
        version: 8,
        sources: {
          'gsi': {
            type: 'raster',
            tiles: [
              'https://cyberjapandata.gsi.go.jp/xyz/std/{z}/{x}/{y}.png'
            ],
            tileSize: 256,
            maxzoom: 18,
            attribution: '地理院地図'
          }
        },
        layers: [
          {
            id: 'gsi-layer',
            type: 'raster',
            source: 'gsi',
            minzoom: 0,
            maxzoom: 19
          }
        ]
      },
      center: initialCenter,
      zoom: initialZoom,
      maxZoom: 19,
      transformRequest: transformRequest
    });

    map.current.addControl(new maplibregl.NavigationControl(), 'top-right');

    map.current.on('load', () => {
      setIsStyleLoaded(true);
      map.current.resize();
    });
    setTimeout(() => {
      if (map.current) map.current.resize();
    }, 500);

    // 自分の現在地マーカー (青い丸印)
    if (currentPosition && typeof currentPosition.lat === 'number' && typeof currentPosition.lng === 'number' && !isNaN(currentPosition.lat) && !isNaN(currentPosition.lng)) {
      const el = document.createElement('div');
      el.className = 'w-5 h-5 bg-blue-500 border-[3px] border-white rounded-full shadow-[0_0_12px_rgba(59,130,246,0.9)] animate-pulse';
      el.title = 'あなたの現在地';
      marker.current = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([currentPosition.lng, currentPosition.lat])
        .addTo(map.current);
      if (!hasCenterTarget) {
        hasCenteredOnSelfRef.current = true;
      }
    }
  }, [cachedTilesMap]); // キャッシュがロードされたら地図を再初期化または追従

  // コンテナサイズ変更時に地図キャンバスをリアルタイム追従リサイズ (PC分割ドラッグ等に対応)
  useEffect(() => {
    if (!mapContainer.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (map.current) {
        map.current.resize();
      }
    });
    observer.observe(mapContainer.current);
    return () => observer.disconnect();
  }, []);

  // 外部からの指定座標へのスムーズ移動 (「地図で位置を確認」押下時)
  useEffect(() => {
    if (map.current && isStyleLoaded && centerTarget && typeof centerTarget.lat === 'number' && typeof centerTarget.lng === 'number') {
      lastLocateTimeRef.current = Date.now();
      try {
        map.current.flyTo({
          center: [centerTarget.lng, centerTarget.lat],
          zoom: centerTarget.zoom || 16,
          essential: true
        });
      } catch (e) {
        console.warn("flyTo failed:", e);
      }
    }
  }, [centerTarget, isStyleLoaded]);

  // 自分の現在地マーカー（青い丸印）の生成・位置追従
  useEffect(() => {
    if (!map.current || !currentPosition || typeof currentPosition.lat !== 'number' || typeof currentPosition.lng !== 'number' || isNaN(currentPosition.lat) || isNaN(currentPosition.lng)) {
      return;
    }

    if (!marker.current) {
      const el = document.createElement('div');
      el.className = 'w-5 h-5 bg-blue-500 border-[3px] border-white rounded-full shadow-[0_0_12px_rgba(59,130,246,0.9)] animate-pulse';
      el.title = 'あなたの現在地';
      marker.current = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([currentPosition.lng, currentPosition.lat])
        .addTo(map.current);
    } else {
      marker.current.setLngLat([currentPosition.lng, currentPosition.lat]);
    }

    // 初回のみ現在地へ自動移動し、以降は他班・現場閲覧を妨げないよう追従引き戻しを行わない
    if (!hasCenteredOnSelfRef.current && !centerTarget && !document.hidden && (Date.now() - lastLocateTimeRef.current) >= 5000) {
      hasCenteredOnSelfRef.current = true;
      map.current.easeTo({
        center: [currentPosition.lng, currentPosition.lat],
        duration: 800
      });
    }
  }, [currentPosition, centerTarget]);

  // 他の団員の軌跡・現在地を描画
  useEffect(() => {
    if (!map.current || !isStyleLoaded) return;

    // 前回の描画データを一旦すべてクリーンアップする (消去漏れ防止)
    renderedUserIdsRef.current.forEach(userId => {
      const sourceId = `track-${userId}`;
      const layerId = `layer-${userId}`;
      const markerId = `marker-${userId}`;

      try {
        if (map.current.getLayer(layerId)) map.current.removeLayer(layerId);
        if (map.current.getSource(sourceId)) map.current.removeSource(sourceId);
      } catch (e) {
        console.warn("Cleanup layers error:", e);
      }
      
      const markerElement = document.getElementById(markerId);
      if (markerElement) markerElement.remove();
    });

    // 新規描画 (直線ラインを廃止し、班ごとの色の小さな丸点・白枠付きで描画)
    memberTracks.forEach(track => {
      const validPoints = (track.points || []).filter(
        p => typeof p.lat === 'number' && typeof p.lng === 'number' && !isNaN(p.lat) && !isNaN(p.lng)
      );
      const hasLatest = track.latestPoint && typeof track.latestPoint.lat === 'number' && typeof track.latestPoint.lng === 'number' && !isNaN(track.latestPoint.lat) && !isNaN(track.latestPoint.lng);
      if (validPoints.length === 0 && (!hasLatest || track.isActive === false)) return;

      const sourceId = `track-${track.userId}`;
      const layerId = `layer-${track.userId}`;
      const markerId = `marker-${track.userId}`;
      const memberColor = getMemberColor(track.userId);

      try {
        if (validPoints.length > 0) {
          map.current.addSource(sourceId, {
            type: 'geojson',
            data: {
              type: 'FeatureCollection',
              features: validPoints.map(p => ({
                type: 'Feature',
                geometry: {
                  type: 'Point',
                  coordinates: [p.lng, p.lat]
                }
              }))
            }
          });

          map.current.addLayer({
            id: layerId,
            type: 'circle',
            source: sourceId,
            paint: {
              'circle-radius': 5.5,
              'circle-color': memberColor,
              'circle-stroke-width': 2,
              'circle-stroke-color': '#FFFFFF',
              'circle-opacity': 0.95
            }
          });
        }

        // 捜索終了済みの班は丸点のみ72時間残し、現在地ラベルは捜索中の班のみ表示する
        if (track.isActive === false) return;

        const lastPoint = hasLatest ? track.latestPoint : validPoints[validPoints.length - 1];
        if (!lastPoint || typeof lastPoint.lat !== 'number' || typeof lastPoint.lng !== 'number' || isNaN(lastPoint.lat) || isNaN(lastPoint.lng)) {
          return; // 位置情報が不正な場合はクラッシュ防止のためピン描画をスキップ
        }

        const markerContainer = document.createElement('div');
        markerContainer.id = markerId;

        const shape = getMemberShape(track.userId || track.userName);

        const el = document.createElement('div');
        el.className = 'relative px-3 py-1.5 text-white text-xs sm:text-sm font-black rounded-xl border-2 border-white shadow-xl select-none whitespace-nowrap w-max tracking-tight flex items-center gap-1.5';
        el.style.backgroundColor = memberColor;

        // 班の識別用ミニ図形アイコンを左端に添える
        const miniSvgWrap = document.createElement('span');
        miniSvgWrap.className = 'inline-flex items-center justify-center shrink-0';
        miniSvgWrap.innerHTML = `<svg width="14" height="14" viewBox="0 0 48 48">${shape.render('#FFFFFF', '#FFFFFF', 2)}</svg>`;
        el.appendChild(miniSvgWrap);

        const nameTextSpan = document.createElement('span');
        nameTextSpan.innerText = track.userName || '団員';
        el.appendChild(nameTextSpan);

        // 下向きの逆三角形のしっぽ (▼)
        const arrow = document.createElement('div');
        arrow.className = 'absolute -bottom-2 left-1/2 -translate-x-1/2 w-0 h-0 border-l-[7px] border-l-transparent border-r-[7px] border-r-transparent border-t-[7px]';
        arrow.style.borderTopColor = memberColor;
        el.appendChild(arrow);

        markerContainer.appendChild(el);

        new maplibregl.Marker({ element: markerContainer, anchor: 'bottom' })
          .setLngLat([lastPoint.lng, lastPoint.lat])
          .addTo(map.current);
      } catch (e) {
        console.error("Failed to render member track:", track.userId, e);
      }
    });

    // 今回描画したIDリストを保存して次回の消去に使用する
    renderedUserIdsRef.current = memberTracks.map(t => t.userId);

  }, [memberTracks, isStyleLoaded]);

  // 3. 報告マーカー (要救助者発見、危険箇所など) を描画
  useEffect(() => {
    if (!map.current || !isStyleLoaded) return;

    // 前回の報告マーカーを一旦すべてクリーンアップする
    renderedReportMarkersRef.current.forEach(markerInstance => {
      markerInstance.remove();
    });
    renderedReportMarkersRef.current = [];

    const newMarkers = [];

    // 新規描画 (報告ごとの色＋班ごとの図形アイコン)
    reportMarkers.forEach((markerData) => {
      const { id, userId, lat, lng, statusCode, userName } = markerData;
      if (typeof lat !== 'number' || typeof lng !== 'number' || isNaN(lat) || isNaN(lng)) {
        return; // 位置情報が不正な場合はクラッシュ防止のためスキップ
      }
      const style = MARKER_STYLE_MAP[statusCode];
      if (!style) return; // プロット対象外のステータス

      const shape = getMemberShape(userId || userName || id);

      // マーカーの親コンテナを作成
      const markerContainer = document.createElement('div');
      markerContainer.className = 'flex flex-col items-center cursor-pointer select-none';

      // 図形アイコン本体 (SVG固定テンプレートのみ使用しXSSを防止)
      const shapeWrapper = document.createElement('div');
      shapeWrapper.className = `drop-shadow-[0_3px_6px_rgba(0,0,0,0.75)] ${style.pulse ? 'animate-pulse' : ''}`;
      shapeWrapper.innerHTML = `
        <svg width="44" height="44" viewBox="0 0 48 48" style="display:block;">
          ${shape.render(style.fill, style.stroke, 3)}
          <text x="24" y="${shape.textY}" text-anchor="middle" dominant-baseline="central" fill="${style.textColor}" font-size="11.5" font-weight="900" font-family="sans-serif">${style.shortText}</text>
        </svg>
      `;
      markerContainer.appendChild(shapeWrapper);

      // 班名バッジ（innerTextで安全に設定）
      if (userName) {
        const nameBadge = document.createElement('div');
        nameBadge.className = '-mt-1 px-1.5 py-0.5 bg-gray-950/90 text-white text-[9px] font-black rounded border border-white/30 shadow whitespace-nowrap max-w-[90px] truncate leading-none';
        nameBadge.innerText = userName;
        markerContainer.appendChild(nameBadge);
      }

      // 位置指示ポインタ（▼）
      const pointer = document.createElement('div');
      pointer.className = 'w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-t-[6px] border-t-white/90';
      markerContainer.appendChild(pointer);

      // 長押し削除トリガー (右クリックまたはロングタップ)
      const handleDeleteTrigger = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (onDeleteMarker && id) {
          if (window.confirm(`この「${style.text}」ピン（${userName || '団員'}）を削除しますか？\n※削除すると本部および他メンバーの画面からも消去されます。`)) {
            onDeleteMarker(id);
          }
        }
      };

      markerContainer.addEventListener('contextmenu', handleDeleteTrigger);

      // スマホ用タッチタイマー長押し検知 (700ms)
      let touchTimer = null;
      markerContainer.addEventListener('touchstart', (e) => {
        touchTimer = setTimeout(() => {
          handleDeleteTrigger(e);
        }, 700);
      }, { passive: true });

      const clearTouchTimer = () => {
        if (touchTimer) {
          clearTimeout(touchTimer);
          touchTimer = null;
        }
      };

      markerContainer.addEventListener('touchend', clearTouchTimer);
      markerContainer.addEventListener('touchmove', clearTouchTimer);
      markerContainer.addEventListener('touchcancel', clearTouchTimer);

      try {
        const m = new maplibregl.Marker({ element: markerContainer, anchor: 'bottom' })
          .setLngLat([lng, lat])
          .addTo(map.current);
        newMarkers.push(m);
      } catch (e) {
        console.error("Failed to add report marker to map:", e);
      }
    });

    renderedReportMarkersRef.current = newMarkers;

  }, [reportMarkers, isStyleLoaded]);

  // 国土地理院マップタイルを確実にBlob化して取得するハイブリッド関数
  const fetchTileAsBlob = async (url) => {
    // 1. referrerPolicy: 'no-referrer' を指定した標準fetch (国土地理院CORS対応のベストプラクティス)
    try {
      const res = await fetch(url, { referrerPolicy: 'no-referrer' });
      if (res.ok) {
        const blob = await res.blob();
        if (blob && blob.size > 0) return blob;
      }
    } catch (e) {
      // fetch失敗時はCanvasフォールバックへ移行
    }

    // 2. HTML5 Canvas 経由での画像描画＆Blobキャプチャ (CORS制限回避)
    return new Promise((resolve) => {
      const img = new Image();
      // crossOrigin をあえて指定しないことで、CORS未設定サーバーでも画像をDOMロード可能に
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.width || 256;
          canvas.height = img.height || 256;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0);
          canvas.toBlob((blob) => {
            resolve(blob);
          }, 'image/png');
        } catch (err) {
          resolve(null);
        }
      };
      img.onerror = () => {
        resolve(null);
      };
      img.src = url;
    });
  };

  // 地図の事前ダウンロード (一括キャッシュ)
  const downloadOmuraMap = async () => {
    if (downloading) return;
    if (onButtonPress) onButtonPress();

    // 事前の書き込み診断 (シークレットモードや空き容量チェック)
    try {
      const testDb = await getDB();
      // テスト用のダミーデータを書き込んで即時消去する
      await testDb.put('tiles', { id: 'write-test-temp', blob: new Blob(['test'], { type: 'text/plain' }) });
      await testDb.delete('tiles', 'write-test-temp');
    } catch (e) {
      alert("【重要：地図保存エラー】\nブラウザの保存領域（IndexedDB）への書き込みに失敗しました。\n\n原因として以下の可能性があります：\n1. Google Chromeの『シークレットモード』を使っている（通常モードで開き直してください）\n2. スマートフォンの空き容量が不足している\n3. ブラウザのストレージアクセス権限が許可されていない");
      return;
    }

    setDownloading(true);

    const zooms = [11, 12, 13, 14, 15, 16];
    const tileList = [];

    zooms.forEach(z => {
      // Zoom 15, 16 は山岳捜索の核心エリア(登山道・分岐・尾根・谷筋)に特化して極詳細ダウンロード
      const bounds = (z >= 15) ? {
        minLon: 129.90, // 西：郡岳・大村側登山口
        maxLon: 130.12, // 東：多良岳・有明側登山口
        minLat: 32.88,  // 南：五家原岳・高来側
        maxLat: 33.08   // 北：経ヶ岳・鹿島嬉野側
      } : OMURA_BOUNDS;

      const xMin = lon2tile(bounds.minLon, z);
      const xMax = lon2tile(bounds.maxLon, z);
      const yMin = lat2tile(bounds.maxLat, z);
      const yMax = lat2tile(bounds.minLat, z);

      for (let x = xMin; x <= xMax; x++) {
        for (let y = yMin; y <= yMax; y++) {
          tileList.push({ z, x, y });
        }
      }
    });

    setDownloadProgress({ current: 0, total: tileList.length });

    let completed = 0;
    let failedCount = 0; // 保存失敗カウンター
    let savedTotalCount = 0; // 成功保存カウント
    let firstErrReason = ""; // 最初の失敗理由

    // 549枚の全タイルを10枚ずつのバッチに分けて確実に全枚数の完了を同期待機
    const batchSize = 10;
    for (let i = 0; i < tileList.length; i += batchSize) {
      const batch = tileList.slice(i, i + batchSize);
      await Promise.all(batch.map(async (tile) => {
        const tileId = `${tile.z}-${tile.x}-${tile.y}`;
        const url = `https://cyberjapandata.gsi.go.jp/xyz/std/${tile.z}/${tile.x}/${tile.y}.png`;

        try {
          const existing = await getCachedTile(tileId);
          if (!existing) {
            const blob = await fetchTileAsBlob(url);
            if (blob && blob.size > 0) {
              await cacheTile(tileId, blob);
              savedTotalCount++;
            } else {
              failedCount++;
              if (!firstErrReason) firstErrReason = "画像の取得またはデータ変換に失敗しました。";
            }
          } else {
            savedTotalCount++; // すでに過去に保存済みの場合も成功枚数として加算
          }
        } catch (e) {
          console.warn(`Tile download failed for: ${tileId}`, e);
          failedCount++;
          if (!firstErrReason) firstErrReason = e.message || String(e);
        } finally {
          completed++;
          setDownloadProgress({ current: completed, total: tileList.length });
        }
      }));
    }

    setDownloading(false);
    // メモリ上のキャッシュと件数を最新化
    await loadTilesToMemory();

    if (failedCount > 0) {
      alert(`ダウンロード処理は完了しましたが、一部の地図（${failedCount}枚）の保存に失敗しました。\n保存成功: ${savedTotalCount} 枚\n詳細原因: ${firstErrReason}`);
    } else {
      alert(`ダウンロード完了！\n${savedTotalCount} 枚の地図タイルをローカルに保存しました。\n多良岳山系全域（大村市・鹿島市・諫早市・嬉野市・太良町）の圏外エリアでもマップを表示可能です。`);
    }
  };

  const handleClearCache = async () => {
    if (onButtonPress) onButtonPress();
    if (window.confirm("保存したオフライン用地図データを全て削除しますか？\n（山に入る前はWi-Fiで再ダウンロードが必要になります）")) {
      await clearTileCache();
      localStorage.removeItem('search_cached_tile_count');
      await loadTilesToMemory();
      // マップを強制的に再描画させるためにリロードを推奨
      window.location.reload();
    }
  };

  return (
    <div className="absolute inset-0 w-full h-full">
      {/* マップコンテナ */}
      <div ref={mapContainer} className="absolute inset-0 bg-slate-900" />

      {/* 地図キャッシュ操作UI */}
      <div className="absolute top-4 left-4 z-10 glass p-3 rounded-2xl max-w-[280px] space-y-2 pointer-events-auto">
        <div className="flex justify-between items-center text-xs font-bold text-gray-200">
          <span>オフライン地図: {cachedCount}枚</span>
        </div>
        
        {downloading ? (
          <div className="space-y-1.5">
            <div className="w-full bg-gray-800 rounded-full h-2 overflow-hidden">
              <div 
                className="bg-rescue-500 h-full transition-all duration-300"
                style={{ width: `${(downloadProgress.current / downloadProgress.total) * 100}%` }}
              />
            </div>
            <p className="text-[10px] text-gray-400 font-mono text-center">
              DL中... {downloadProgress.current} / {downloadProgress.total} Tiles
            </p>
          </div>
        ) : (
          <div className="flex gap-2">
            <button
              onClick={downloadOmuraMap}
              className="flex-1 py-2 px-3 bg-rescue-500 hover:bg-rescue-600 active:scale-95 text-white text-[11px] font-black rounded-lg flex items-center justify-center gap-1 transition-all"
            >
              多良岳山系全域を一括保存
            </button>
            {cachedCount > 0 && (
              <button
                onClick={handleClearCache}
                className="p-2 bg-gray-800 hover:bg-red-950 text-gray-400 hover:text-red-400 rounded-lg active:scale-95 transition-all"
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        )}
      </div>

      {/* 自分の現在地へ移動するボタン */}
      {currentPosition && typeof currentPosition.lat === 'number' && typeof currentPosition.lng === 'number' && (
        <button
          type="button"
          onClick={() => {
            if (onButtonPress) onButtonPress();
            if (map.current) {
              lastLocateTimeRef.current = Date.now();
              map.current.flyTo({
                center: [currentPosition.lng, currentPosition.lat],
                zoom: Math.max(map.current.getZoom(), 15),
                essential: true
              });
            }
          }}
          title="自分の現在地へ移動"
          className="absolute bottom-9 right-3 z-10 px-3 py-2 bg-gray-900/90 hover:bg-blue-600 active:scale-95 text-white text-xs font-black rounded-full border border-blue-400/50 shadow-xl flex items-center gap-1.5 transition-all cursor-pointer"
        >
          <Crosshair size={15} className="text-blue-400" />
          <span>現在地</span>
        </button>
      )}

      {/* コピーライト表記 */}
      <div className="absolute bottom-2 right-2 z-10 px-2 py-0.5 bg-black/55 text-white text-[9px] font-bold rounded">
        地理院地図
      </div>
    </div>
  );
}
