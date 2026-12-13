import React from 'react';
import {
  Compass,
  ShieldCheck,
  Cpu,
  ArrowLeft,
  MessageCircle,
  Download,
  Smartphone,
  Laptop,
  HelpCircle,
  Sliders,
  Bell,
  Volume2,
  MapPin,
  Zap,
  Info,
  Eye,
  UserCheck,
  Users,
  Maximize2,
  BatteryCharging
} from 'lucide-react';
import { APP_VERSION } from '../config/version';

export default function GuideView({ onGoBack }) {
  return (
    <div className="h-[100dvh] w-full bg-gray-950 text-white font-sans overflow-y-auto select-none">
      {/* ナビゲーションバー */}
      <header className="sticky top-0 bg-gray-900/95 backdrop-blur border-b border-gray-800 z-50 px-4 py-3">
        <div className="max-w-4xl mx-auto flex justify-between items-center">
          <div className="flex items-center gap-2.5">
            {onGoBack ? (
              <button
                type="button"
                onClick={onGoBack}
                className="p-2 bg-gray-800 hover:bg-gray-700 active:scale-95 rounded-xl transition-all text-gray-400 hover:text-white cursor-pointer"
                title="起動画面に戻る"
              >
                <ArrowLeft size={16} className="text-rescue-500" />
              </button>
            ) : (
              <div className="w-8 h-8 bg-rescue-500 rounded-lg flex items-center justify-center shadow-lg">
                <Compass size={18} className="text-white" />
              </div>
            )}
            <div>
              <h1 className="text-sm font-black tracking-tight text-white">Search大村市消防団</h1>
              <p className="text-[9px] text-rescue-500 font-bold tracking-wider">公式取扱説明書</p>
            </div>
          </div>
          <div className="text-[10px] text-gray-300 font-bold bg-gray-950 px-3 py-1 rounded-full border border-gray-800">
            公式利用者ガイド {APP_VERSION}
          </div>
        </div>
      </header>

      {/* メインビジュアル */}
      <section className="relative bg-gradient-to-b from-gray-900 via-gray-950 to-gray-950 py-10 px-4 border-b border-gray-900">
        <div className="max-w-3xl mx-auto text-center space-y-4">
          <div className="flex flex-wrap justify-center items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-rescue-500/10 text-rescue-500 text-xs font-black rounded-full border border-rescue-500/20">
              <Cpu size={12} /> 次世代山岳救助支援システム
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 bg-blue-500/10 text-blue-400 text-xs font-mono font-black rounded-full border border-blue-500/20">
              {APP_VERSION} 最新バージョン対応
            </span>
          </div>
          <h2 className="text-2xl md:text-3xl font-black tracking-tight text-white leading-tight">
            Search大村市消防団<br />
            <span className="text-lg md:text-xl text-rescue-400 font-extrabold">
              公式取扱説明書 ＆ 最新機能マニュアル {APP_VERSION}
            </span>
          </h2>
          <p className="text-xs md:text-sm text-gray-400 max-w-xl mx-auto leading-relaxed font-medium">
            電波の届かない・または極めて微弱な山岳エリアにおいて、消防団員の現在地と活動状況を指揮本部・全捜索班へリアルタイムで共有し、迅速かつ安全な山岳捜索・救助を実現する完全オフライン・衛星通信連携システムです。
          </p>
        </div>
      </section>

      {/* メインコンテンツ */}
      <main className="max-w-4xl mx-auto py-8 px-4 space-y-10">
        {/* 最新アプデ新機能ハイライト */}
        <section className="bg-gradient-to-r from-orange-950/40 via-gray-900 to-orange-950/40 p-5 sm:p-6 rounded-3xl border-2 border-rescue-500/40 space-y-4 shadow-2xl">
          <div className="flex items-center gap-2.5 border-b border-rescue-500/30 pb-3">
            <Zap size={22} className="text-rescue-400 animate-pulse shrink-0" />
            <div>
              <h3 className="text-base font-black text-white">{APP_VERSION} 新登場！最新の進化ポイント</h3>
              <p className="text-[11px] text-rescue-300 font-bold">
                リーダー／同行者の役割分担・省電力足跡記録・完全プッシュ通知に対応
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-black/50 p-4 rounded-2xl border border-gray-800 space-y-2">
              <div className="flex items-center gap-2 text-blue-400 font-black text-xs">
                <Users size={16} /> 1. リーダー画面・同行者画面（閲覧専用）の2分割
              </div>
              <p className="text-xs text-gray-300 leading-relaxed font-medium">
                「活動団員 画面」から、報告送信を行う<strong className="text-white">「捜索班リーダー画面」</strong>と、地図・各班の状況・本部指示を安全に確認できる<strong className="text-white">「捜索班同行者画面（閲覧専用）」</strong>の2つを選べるようになり、重複送信や誤削除を防止できます。
              </p>
            </div>

            <div className="bg-black/50 p-4 rounded-2xl border border-gray-800 space-y-2">
              <div className="flex items-center gap-2 text-emerald-400 font-black text-xs">
                <Bell size={16} /> 2. アプリ未起動でも届く完全プッシュ通知 ＆ 通知ON/OFF
              </div>
              <p className="text-xs text-gray-300 leading-relaxed font-medium">
                アプリを閉じていたり長時間スリープ中でも、本部指示や現場報告がロック画面へ直接届きます。また、本部・リーダー・同行者すべての画面上部に<strong className="text-white">「🔔 通知ON / 🔕 通知OFF」</strong>ボタンを搭載し、ワンタップで通知を切り替えられます。
              </p>
            </div>

            <div className="bg-black/50 p-4 rounded-2xl border border-gray-800 space-y-2">
              <div className="flex items-center gap-2 text-rescue-400 font-black text-xs">
                <Volume2 size={16} /> 3. 全利用者への警報音 ＆ 画面ポップアップ通知
              </div>
              <p className="text-xs text-gray-300 leading-relaxed font-medium">
                本部からの緊急指示はもちろん、各班が報告ボタンやメッセージを送信した際も、本部・他班リーダー・同行者の画面に警報音（緊急報告は3連警報）と詳細ポップアップが表示され、「地図で位置を確認」から一発で該当位置へ移動できます。
              </p>
            </div>

            <div className="bg-black/50 p-4 rounded-2xl border border-gray-800 space-y-2">
              <div className="flex items-center gap-2 text-yellow-400 font-black text-xs">
                <BatteryCharging size={16} /> 4. 10分おきの省電力足跡ドット（直線ライン廃止）
              </div>
              <p className="text-xs text-gray-300 leading-relaxed font-medium">
                常時GPSによるバッテリー消耗と不自然な直線ラインを廃止し、捜索中は<strong className="text-white">10分に1回だけ単発GPSで班ごとの色の丸点（白枠付き）</strong>を静かに地図へ残します（通知音や履歴は鳴らしません）。
              </p>
            </div>

            <div className="bg-black/50 p-4 rounded-2xl border border-gray-800 space-y-2">
              <div className="flex items-center gap-2 text-purple-400 font-black text-xs">
                <MapPin size={16} /> 5. 班別図形アイコン・終了ピン・72時間保持
              </div>
              <p className="text-xs text-gray-300 leading-relaxed font-medium">
                ピンは<strong className="text-white">報告の種類で色分け</strong>、<strong className="text-white">捜索班ごとに図形の形（丸・四角・ひし形・三角など）</strong>を変えて識別します。「捜索終了」を押した地点にもグレーの「終了」ピンが残り、過去ピン・足跡ドットとも<strong className="text-white">72時間（3日間）</strong>保持されます（危険箇所は無期限）。
              </p>
            </div>

            <div className="bg-black/50 p-4 rounded-2xl border border-gray-800 space-y-2">
              <div className="flex items-center gap-2 text-orange-400 font-black text-xs">
                <Maximize2 size={16} /> 6. 操作プッシュ音 ＆ PC本部画面のサイズ調整
              </div>
              <p className="text-xs text-gray-300 leading-relaxed font-medium">
                団員画面で各種ボタンを押すとオフラインでも軽快なプッシュ音が鳴ります。また、PCで本部画面を開いた際は、指令画面と地図の境目を<strong className="text-white">マウスでつまんで自由に幅調整</strong>したり、ワンクリックで地図を全画面表示できます。
              </p>
            </div>
          </div>
        </section>

        {/* 重要コンセプト */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="bg-gray-900/60 border border-gray-850 p-5 rounded-2xl space-y-3 shadow-xl">
            <div className="w-10 h-10 bg-blue-600/10 border border-blue-500/20 rounded-xl flex items-center justify-center text-blue-400">
              <Cpu size={20} />
            </div>
            <h3 className="text-base font-black text-white">人工衛星との直接通信（衛星アンテナ対応）</h3>
            <p className="text-xs text-gray-400 leading-relaxed font-medium">
              スターリンク等の人工衛星とスマートフォン間の直接通信に対応。送受信データを数十バイトの軽量テキストに極限まで圧縮し、通信応答を待たずに連続自動送信を行うことで、衛星通信下でも途切れることなくデータを届けることが可能です。
            </p>
          </div>

          <div className="bg-gray-900/60 border border-gray-850 p-5 rounded-2xl space-y-3 shadow-xl">
            <div className="w-10 h-10 bg-emerald-600/10 border border-emerald-500/20 rounded-xl flex items-center justify-center text-emerald-400">
              <ShieldCheck size={20} />
            </div>
            <h3 className="text-base font-black text-white">個人情報を一切取り扱わない安心設計</h3>
            <p className="text-xs text-gray-400 leading-relaxed font-medium">
              救助団員のプライバシー保護とセキュリティの観点から、個人名の登録・ログイン情報は不要です。活動時には「任意の所属名（例：1班、15分団 等）」と「自動生成される匿名ランダムID」のみで識別し、個人情報は一切取り扱いません。
            </p>
          </div>
        </div>

        {/* 1. 公式LINE連携 */}
        <section className="bg-gray-900/40 p-5 rounded-2xl border border-gray-850 space-y-3 shadow-lg">
          <h3 className="text-base font-black text-white border-l-4 border-rescue-500 pl-3 flex items-center gap-2">
            <MessageCircle size={18} className="text-rescue-500" /> 本アプリについて（公式LINE連携）
          </h3>
          <p className="text-xs text-gray-400 leading-relaxed font-medium">
            団員専用の「大村市消防団公式LINEアカウント」のトークメニュー内に配置されたボタンから、ワンタップで直接本システムにアクセス・起動できます。LINEと併用することで、災害時・捜索活動時に迅速に捜索隊形を構築できます。
          </p>
        </section>

        {/* 2. ホーム画面への追加手順 */}
        <section className="bg-gray-900/40 p-5 rounded-2xl border border-gray-850 space-y-4 shadow-lg">
          <h3 className="text-base font-black text-white border-l-4 border-rescue-500 pl-3 flex items-center gap-2">
            <Download size={18} className="text-rescue-500" /> スマホのホーム画面に追加する（導入手順）
          </h3>
          <p className="text-xs text-gray-400 leading-relaxed font-medium">
            ホーム画面に追加することで、一般のアプリと同様にアイコンから直接起動でき、アプリを閉じた状態での完全プッシュ通知や全画面表示が利用できるようになります。活動前に必ず追加しておいてください。
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-black/40 border border-gray-850 p-4 rounded-xl space-y-2">
              <span className="text-[10px] font-black bg-blue-900/40 text-blue-400 border border-blue-500/20 px-2 py-0.5 rounded-full">
                iPhone（サファリ）の手順
              </span>
              <ul className="list-decimal pl-4 text-xs text-gray-400 space-y-1.5 font-medium leading-relaxed">
                <li>サファリで本アプリを開きます。</li>
                <li>下部の <strong className="text-white">共有アイコン（四角から上矢印）</strong> をタップします。</li>
                <li><strong className="text-white">「ホーム画面に追加」</strong> をタップします。</li>
              </ul>
            </div>

            <div className="bg-black/40 border border-gray-850 p-4 rounded-xl space-y-2">
              <span className="text-[10px] font-black bg-emerald-900/40 text-emerald-400 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                Android（クローム）の手順
              </span>
              <ul className="list-decimal pl-4 text-xs text-gray-400 space-y-1.5 font-medium leading-relaxed">
                <li>クロームで本アプリを開きます。</li>
                <li>右上の <strong className="text-white">3点リーダー（縦に丸3つ）</strong> をタップします。</li>
                <li><strong className="text-white">「ホーム画面に追加」</strong> または「アプリをインストール」を選択します。</li>
              </ul>
            </div>
          </div>
        </section>

        {/* 3. アプリ詳細操作マニュアル */}
        <section className="space-y-5">
          <h3 className="text-base font-black text-white border-l-4 border-rescue-500 pl-3 flex items-center gap-2">
            <Sliders size={18} className="text-rescue-500" /> アプリ詳細操作マニュアル {APP_VERSION}
          </h3>

          <div className="space-y-5">
            {/* 3.1 捜索班リーダー用画面の操作手順 */}
            <div className="bg-gray-900/30 p-5 rounded-2xl border border-blue-900/40 space-y-3">
              <div className="flex items-center gap-2 border-b border-gray-850 pb-2">
                <UserCheck size={18} className="text-blue-400" />
                <h4 className="text-sm font-black text-white">【捜索班リーダー用】スマートフォンの操作手順（報告・送信）</h4>
              </div>
              <ul className="list-decimal pl-4 text-xs text-gray-400 space-y-3 leading-relaxed font-medium">
                <li>
                  <strong className="text-white block mb-0.5">① 画面の選択と所属記入・通知設定</strong>
                  起動画面で「活動団員 画面」→「捜索班リーダー 画面」を選択し、所属名（例：15分団、1班）を入力します。上部に「🔔 通知を有効にしますか？」が出ている場合は許可しておきます。画面右上の「🔔 通知ON / 🔕 通知OFF」でいつでも受信を切り替えられます。
                </li>
                <li>
                  <strong className="text-white block mb-0.5">② 捜索の開始と10分おきの自動足跡ドット</strong>
                  「捜索開始」を押すと確認のプッシュ音が鳴り、ボタンが青く「現在地報告」に変わります。捜索中は電池節約のため、10分に1回だけ現在地を静かに地図へ丸点として記録します（手動の現在地報告もいつでも押せます）。
                </li>
                <li>
                  <strong className="text-white block mb-0.5">③ 状況に応じた報告 ＆ 班ごとの図形アイコン</strong>
                  「異状なし」「要救助者発見」「救助要請」「危険箇所」を押すと、プッシュ音とともに地図上へ即座に報告色の図形アイコン（班ごとの形）が描画され、本部・他班・同行者へ警報音とポップアップで通知されます。
                </li>
                <li>
                  <strong className="text-white block mb-0.5">④ 現場伝達事項（テキスト）の送信と他班報告の受信</strong>
                  伝達欄に文章を入力して送信ボタンを押すと全端末へ通知されます。また、他班からの報告や本部からの緊急指示を受信すると警報音とポップアップが表示され、「地図で位置を確認」から場所を確認できます。
                </li>
                <li>
                  <strong className="text-white block mb-0.5">⑤ 捜索の終了（72時間保持 ＆ 長押し個別削除）</strong>
                  「捜索終了」を押すと終了地点にグレーの「終了」ピンが残り、歩いた足跡ドットと各報告ピンも終了後72時間（3日間）地図上に保持されます（間違えて打ったピンは長押しで1つずつ削除できます）。
                </li>
                <li>
                  <strong className="text-white block mb-0.5">⑥ 多良岳山系全域・最詳細オフライン拡大地形図の一括保存</strong>
                  「地図」タブから「多良岳山系全域を一括保存」を押すと、最詳細拡大地形図が端末に保存され、圏外の山中でも等高線や谷筋・分岐を鮮明に表示できます。
                </li>
              </ul>
            </div>

            {/* 3.2 捜索班同行者用画面の操作手順 */}
            <div className="bg-gray-900/30 p-5 rounded-2xl border border-emerald-900/40 space-y-3">
              <div className="flex items-center gap-2 border-b border-gray-850 pb-2">
                <Eye size={18} className="text-emerald-400" />
                <h4 className="text-sm font-black text-white">【捜索班同行者用】スマートフォンの操作手順（閲覧専用）</h4>
              </div>
              <ul className="list-decimal pl-4 text-xs text-gray-400 space-y-3 leading-relaxed font-medium">
                <li>
                  <strong className="text-white block mb-0.5">① 誤送信・誤削除ゼロの安全な閲覧モード</strong>
                  起動画面で「活動団員 画面」→「捜索班同行者 画面」を選びます。報告送信ボタンやピン削除機能が無効化されているため、ポケットの中での誤操作を防げます。
                </li>
                <li>
                  <strong className="text-white block mb-0.5">② 3つのタブで状況を確認（地図・各班の状況・本部指示）</strong>
                  下部タブから「地図（他班の位置・足跡ドット・報告ピン＋自分の現在地青い丸）」「各班の状況（活動中の班一覧と最新履歴）」「本部指示（全員向けの指示履歴）」を自由に切り替えられます。各班カードの「地図で確認」を押すとその場所へ地図が移動します。
                </li>
                <li>
                  <strong className="text-white block mb-0.5">③ 自班・他班の報告や本部指示のリアルタイム受信</strong>
                  自班のリーダーや他班が報告・メッセージを送った際、および本部から全体指示が届いた際に、警報音・通知・ポップアップでお知らせします。右上の「🔔 通知ON / 🔕 通知OFF」ボタンでいつでも通知の停止・再開が可能です。
                </li>
                <li>
                  <strong className="text-white block mb-0.5">④ オフライン地図の事前保存</strong>
                  「地図」タブの「多良岳山系全域を一括保存」は同行者画面でもそのまま使えます。山に入る前に Wi-Fi 環境で保存しておくと安心です。
                </li>
              </ul>
            </div>

            {/* 3.3 本部指令画面の操作手順 */}
            <div className="bg-gray-900/30 p-5 rounded-2xl border border-rescue-900/40 space-y-3">
              <div className="flex items-center gap-2 border-b border-gray-850 pb-2">
                <Laptop size={18} className="text-rescue-400" />
                <h4 className="text-sm font-black text-white">【指揮本部用】PC・タブレット・スマホの操作手順</h4>
              </div>
              <ul className="list-decimal pl-4 text-xs text-gray-400 space-y-3 leading-relaxed font-medium">
                <li>
                  <strong className="text-white block mb-0.5">① PCでの画面幅調整 ＆ 全画面表示</strong>
                  パソコンで開いた場合、左側の指令パネルと右側の地図の境目にある縦のつまみバーをマウスで左右にドラッグして大きさを自由に変更できます。境目の「◀」ボタンで指令パネルを隠して地図を100%全画面表示することも可能です。
                </li>
                <li>
                  <strong className="text-white block mb-0.5">② 班ごとの図形ピン・足跡ドット追跡 ＆ 長押し削除</strong>
                  地図上に全班の現在地ラベル（図形付き）、10分おきの足跡丸点、各報告の図形アイコンが表示されます。不要なピンは長押し（PCは右クリック）で個別に削除でき、全端末へ即時同期されます。
                </li>
                <li>
                  <strong className="text-white block mb-0.5">③ 現場報告ポップアップと「地図で位置を確認」</strong>
                  現場から報告や伝達事項が届くと画面中央に大きなポップアップと通知音が鳴り、「地図で位置を確認」を押すと該当座標へスムーズに移動します（※10分おきの自動足跡ドットでは鳴りません）。
                </li>
                <li>
                  <strong className="text-white block mb-0.5">④ 緊急指示の送信（完全プッシュ通知連携）</strong>
                  「全員」または「特定の班」を選んで指示を送ると、相手端末の画面が閉じていてもプッシュ通知が届き、アプリが開いている端末では大音量サイレンが作動します。
                </li>
                <li>
                  <strong className="text-white block mb-0.5">⑤ 受信履歴・地図ピンの一括削除（2パターン選択）</strong>
                  受信履歴のゴミ箱ボタンを押すと、<strong className="text-purple-300">「危険箇所ピンを残して削除（通常）」</strong>と<strong className="text-red-300">「危険箇所も含めすべて完全削除（初期化）」</strong>を選べます。捜索案件の終了時や訓練後の後片付けにご活用ください。
                </li>
              </ul>
            </div>
          </div>
        </section>

        {/* 4. 通知・バイブレーション・対応機種に関するQ&A */}
        <section className="bg-gray-900/50 p-5 rounded-2xl border border-gray-800 space-y-4 shadow-xl">
          <h3 className="text-base font-black text-white flex items-center gap-2 border-l-4 border-rescue-500 pl-3">
            <HelpCircle size={18} className="text-rescue-500" /> 通知・バイブレーション・対応機種に関するQ&A
          </h3>
          <div className="space-y-4 text-xs font-medium">
            <div className="space-y-1 bg-black/40 p-3.5 rounded-xl border border-gray-850">
              <h4 className="font-black text-yellow-300 flex items-center gap-1.5">
                <Info size={14} className="text-rescue-400 shrink-0" /> Q. アプリを閉じていても（起動していなくても）通知は届きますか？
              </h4>
              <p className="text-gray-300 leading-relaxed pt-1">
                はい、{APP_VERSION} から<strong className="text-emerald-400">完全プッシュ通知</strong>に対応しました。あらかじめ「ホーム画面に追加」したアイコンからアプリを開き、通知を「許可」かつアプリ上部のスイッチを「🔔 通知ON」にしておけば、アプリを閉じていても長時間スリープしていてもロック画面へ通知が届きます（iPhone は iOS 16.4 以降が対象）。
              </p>
            </div>

            <div className="space-y-1 bg-black/40 p-3.5 rounded-xl border border-gray-850">
              <h4 className="font-black text-yellow-300 flex items-center gap-1.5">
                <Info size={14} className="text-rescue-400 shrink-0" /> Q. 普段の日や訓練以外のときに通知を止めたいときはどうすればいいですか？
              </h4>
              <p className="text-gray-300 leading-relaxed pt-1">
                本部・リーダー・同行者のどの画面でも、上部ヘッダーにある<strong className="text-white">「🔔 通知ON」</strong>ボタンを1回タップして<strong className="text-gray-200">「🔕 通知OFF」</strong>に切り替えてください。アプリを閉じている間のプッシュ通知も、開いている間の警報音・ポップアップもすべて停止します（地図や状況一覧の更新自体は止まりません）。再度受け取りたいときは同じボタンを押して ON に戻してください。
              </p>
            </div>

            <div className="space-y-1 bg-black/40 p-3.5 rounded-xl border border-gray-850">
              <h4 className="font-black text-yellow-300 flex items-center gap-1.5">
                <Info size={14} className="text-rescue-400 shrink-0" /> Q. iPhoneで通知音やボタンのプッシュ音が鳴らない・バイブのみになる原因は？
              </h4>
              <p className="text-gray-300 leading-relaxed pt-1">
                <strong className="text-white block mb-1">【原因1：iPhone本体のマナーモード（静音スイッチ）がオンになっている】</strong>
                iPhone本体左側面にあるスイッチが<strong className="text-orange-400">「オレンジ色（マナーモード中）」</strong>の場合、iPhoneの仕様により通知音やアプリの音声が消音されバイブのみになります。音を鳴らすにはスイッチを切り替えてマナーモードを解除し、音量を上げてください。
                <br /><br />
                <strong className="text-white block mb-1">【原因2：iPhone画面を表示中のOS通知無音化制限】</strong>
                iPhoneでアプリ画面を開いている最中はAppleの仕様でOS標準通知音が無音化されるため、本アプリでは画面表示中も確実に着信音やプッシュ音が鳴るようアプリ独自の音声再生機能で補填しています。
              </p>
            </div>

            <div className="space-y-1 bg-black/40 p-3.5 rounded-xl border border-gray-850">
              <h4 className="font-black text-yellow-300 flex items-center gap-1.5">
                <Info size={14} className="text-rescue-400 shrink-0" /> Q. iPhone 7 等の旧機種（iOS 15以前）での動作範囲と対応は？
              </h4>
              <p className="text-gray-300 leading-relaxed pt-1">
                iPhone 7（iOS 15以前）はAppleの仕様上、スリープ中・未起動時のWebプッシュ通知機能（iOS 16.4以上対応）には非対応となりますが、<strong className="text-rescue-400">「画面表示中のオフライン地図閲覧・最詳細拡大マップ一括保存・現在地取得・全報告(ST01〜06)送信・操作プッシュ音・着信音再生」などの主要機能は iPhone 7 であっても 100% 快適動作</strong>いたします。
              </p>
            </div>

            <div className="space-y-1 bg-black/40 p-3.5 rounded-xl border border-gray-850">
              <h4 className="font-black text-yellow-300 flex items-center gap-1.5">
                <Info size={14} className="text-rescue-400 shrink-0" /> Q. 本部画面をiPhoneやPCで運用する際のおすすめの設定は？
              </h4>
              <p className="text-gray-300 leading-relaxed pt-1">
                指揮本部でiPhoneを使用する場合は充電ケーブルに接続し、iPhoneの <strong>「設定」➔「画面表示と明るさ」➔「自動ロック」を「なし」</strong> にして常時点灯で置いておくと最も確実です。また、パソコンで本部を開く場合は指令画面と地図の分割バーをドラッグして地図を広めに表示して運用するのがおすすめです。
              </p>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
