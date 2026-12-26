# Maglev設定リファレンス

_Android版Maglevの全39画面・245個の設定項目を、分かりやすい説明とデフォルト値付きで一覧できる索引です。各項目の意味と初期値を確認できます。_

Maglevの**Settings**タブ上部にある検索ボックスを使うと、任意のオプションへ直接移動して強調表示できます。このページには39画面・245個のすべてのオプションが載っています。

## About

| オプション | セクション | 説明 |
|---|---|---|
| Help and guides | General | ブラウザでMaglevのユーザーガイドを開きます。 |
| Report a bug | General | アプリのバージョンと端末情報を入力済みでGitHubのバグ報告フォームを開きます。可能な場合はデバッグログまたはクラッシュレポートも添えてください。 |
| Export debug log | General | デバッグログを作成して共有シートを開きます。ファイル名やWebサイトのアドレスが含まれる場合がある旨の警告が出ます。バグを報告するときに使い、信頼できる相手にだけ共有してください。 |
| Built by Kaos | General | 開発者Kaosのクレジットを表示し、GitHubのMaglevソースコードを開きます。 |
| Reddit community | General | RedditのMaglevコミュニティr/MaglevDownloaderを開きます。 |
| Support Maglev | General | GitHub Sponsors、Ko-fi、UPIなど、Maglevを支援する方法を開きます。Maglevを無料・広告なしに保つために役立てたいときに使ってください。 |
| Clear crash log | General | このスマホに保存されたクラッシュログを削除します。クラッシュログがあるときだけ表示されます。 |
| Website | General | ブラウザでMaglevのWebサイトを開きます。ビルドにWebサイトのアドレスが含まれるときだけ表示されます。 |
| Privacy policy | General | ブラウザでプライバシーポリシーを開きます。ビルドにプライバシーポリシーのアドレスが含まれるときだけ表示されます。 |
| Open-source license | General | GPL-3.0を表示し、ライセンスページを開きます。 |
| Source code on GitHub | General | GitHubのMaglevソースコードを開きます。 |
| Copy crash report | General | バグ報告に貼り付けられるようクラッシュレポートをコピーします。クラッシュログがあるときだけ表示されます。 |
| Clear slow start notes | General | 記録された起動の遅さに関するメモを削除します。 |
| Copy slow start report | General | バグ報告に貼り付けられるよう、起動の遅さに関するレポートをクリップボードにコピーします。 |

## Adding and finishing

| オプション | セクション | 説明 |
|---|---|---|
| Close when done | When downloads finish | 最後のダウンロードが完了したあとにMaglevを閉じます。デフォルト：オフ。 |
| Resume after restart | When downloads finish | スマホの再起動やMaglevの更新後にダウンロードを続けます。デフォルト：オン。 |
| Start shared links right away | Adding downloads | 共有されたマグネット、 torrentファイル、ファイルリンクを、カードなしですべてのファイルごとすぐに開始します。デフォルト：オフ。ファイルマネージャーからのtorrentファイルは引き続きファイル選択を尋ね、Webページは引き続きカードを表示します。 |
| Ask about copied links | Adding downloads | Maglevを開いたとき、クリップボードのリンクをダウンロードするか尋ねます。デフォルト：オン。Maglevがクリップボードを読むとAndroidが通知を表示します。 |
| Parts per download | Link downloads | リンクのダウンロードで使う接続数を設定します。デフォルト：8。パーツが多いと速くなることがありますが、同時接続数を制限するサーバーではMaglevは1接続を使います。 |
| Video stream parts at once | Link downloads | 動画ストリームの断片を同時に取得する数を設定します。デフォルト：6。高速回線では多くすると速くなり、メモリをより使います。 |
| Retry failed downloads | Link downloads | 失敗したリンクのダウンロードが自動で再試行するまでの待ち時間を1〜1440分またはオフで設定します。デフォルト：5分。接続不良やサーバー混雑で失敗したダウンロードだけが再試行します。 |
| Retry with no limit | Link downloads | 失敗したダウンロードを3回で止めず、同じ待ち時間で再試行し続けます。デフォルト：オフ。Retry failed downloadsがオフでないときだけ表示されます。 |

## Advanced network

| オプション | セクション | 説明 |
|---|---|---|
| Incoming port | Connection | 受信ピア接続のためにMaglevが待ち受けるポート（1024〜65535）。デフォルト：6881。 |
| UPnP | Connection | ルーターに受信ポートを自動で開けるよう要求します。デフォルト：オン。 |
| DHT | Connection | 分散ハッシュテーブルを通して、トラッカーなしでピアを見つけます。デフォルト：オン。 |
| Local peer discovery | Connection | ローカルネットワーク内で同じトレントのピアを見つけます。デフォルト：オン。 |
| SOCKS5 proxy | Proxy | ピアとWebの通信をSOCKS5プロキシ経由で送ります。デフォルト：オフ。 |
| Host | Proxy | SOCKS5プロキシのアドレス。デフォルト：127.0.0.1。 |
| Port | Proxy | SOCKS5プロキシが待ち受けるポート。デフォルト：1080。 |
| Username | Proxy | ログインが必要なプロキシのユーザー名。デフォルト：なし。 |
| Password | Proxy | ログインが必要なプロキシのパスワード。デフォルト：なし。 |
| Encrypt peer connections | Encryption | ピア接続を可能なとき、常に、または決して暗号化しないかを選びます。デフォルト：可能なとき。 |
| Block bad addresses | IP blocklist | 選んだブロックリストファイルに載っているアドレスのピアをブロックします。デフォルト：オフ。 |

## Appearance

| オプション | セクション | 説明 |
|---|---|---|
| Mode | General | アプリの見た目を設定します：OLED、Dim、Light、System。デフォルト：OLED。スマホのダーク／ライト設定に合わせるにはSystemを選びます。 |
| Accent | General | ボタン、アクティブ状態、進捗表示に使う強調色を選びます。デフォルト：Lime。 |
| Font | General | インターフェースのフォントスタイルを選びます：Clean、Retro、Mono。デフォルト：Clean。選ぶとすぐに反映されます。 |
| Download page look | General | ダウンロードページで各ダウンロードに表示する量を選びます：CompactまたはDetailed。デフォルト：Compact。Detailedは容量、接続、タイミングを追加します。 |
| Transfer name lines | General | 長い転送名がカード上で使える行数、またはすべて表示するFull nameを設定します。デフォルト：2。 |
| File name lines | General | 長いファイル名やフォルダ名がトレントのファイル一覧で使える行数、またはすべて表示するFull nameを設定します。デフォルト：2。 |
| Speed totals | General | 転送の上に合計のダウンロード速度とアップロード速度をPause all付きで表示します。デフォルト：オフ。 |
| Tabs | General | バーに表示するタブとその順序を選びます。TransfersとSettingsは常に表示されます。デフォルト：Feedsは非表示。AssistantタブはSettingsでアシスタントがオンのときだけ表示されます。 |
| Reorder tabs | General | タブを上下に動かして順序を変えるシートを開きます。 |
| App icon | General | ホーム画面でMaglevが使うランチャーアイコンを選びます。デフォルト：Teal。Androidのみで、変更はMaglevを離れたあとに反映されます。 |
| Swipe to pause or remove | General | ダウンロードを右にスワイプして一時停止・再開、左にスワイプして一覧から削除できるようにします。デフォルト：オン。一覧から削除してもファイルは保持されます。 |
| Vibration | General | タップ時、ダウンロード開始時、完了時の短い振動をオンまたはオフにします。デフォルト：オン。通知の振動は代わりにAndroidの設定で行います。 |
| Show file type icons in Transfers | General | Transfersの各ダウンロードにファイルの種類のアイコンを表示します。デフォルト：オン。 |

## Assistant

| オプション | セクション | 説明 |
|---|---|---|
| Assistant | General | Assistantタブを追加します。オフのときはタブが隠れ、どこにも何も送られません。デフォルト：オフ。 |
| Tokens used | General | このスマホでアシスタントが送受信したトークン数で、2行目に入力と出力が表示されます。初めて使用したあとにだけ表示されます。 |
| Show the usage notice again | General | 次にAssistantタブを開いたときに利用案内を再表示します。一度案内に同意したあとにだけ表示されます。 |
| Address | Provider | Ollamaなど、自分のOpenAI互換サーバーを動かしているコンピューターのアドレス。Customプロバイダーで表示され、プライベートアドレスではhttpが許可されます。 |
| Use another provider or paste a key | Provider | プロバイダーを選び、APIキーを貼り付け、モデルを選んでテストするフォームを開きます。キーは安全なストレージに保存されます。 |

## Auto-download

| オプション | セクション | 説明 |
|---|---|---|
| Download new items automatically | General | バックグラウンドでフィードを確認し、一致するトレントを追加します。デフォルト：オフ。 |
| Check every | General | 自動ダウンロードがオンのとき、バックグラウンド確認を実行する間隔。デフォルト：30分。 |
| Add rule | Rules | 新しいフィード項目のうち何をダウンロードするか、どのフィードからかを選ぶルールエディターを開きます。 |
| Check now | Status | 次の確認を待たずにフィードの確認をすぐ実行します。見つかった内容は上の状態に表示されます。 |
| Open Feeds | Rules | フィードをフォローするFeedsタブを開きます。フォローするまではAdd ruleの代わりに表示されます。 |
| Skip episodes I already have | Rules | ほかの画質が出てきても各エピソードを1回だけ追加します。オフでは一致するすべての項目を追加します。デフォルト：オン。 |
| Start paused | Rules | 追加したトレントは再開するまで待機します。デフォルト：オフ。 |
| Rule is on | Rules | このルールを実行するかどうか。オフでは一覧に残りますが何も追加しません。デフォルト：オン。 |

## Backup and restore

| オプション | セクション | 説明 |
|---|---|---|
| Export backup | General | 設定、ブックマーク、リスト、トレント、ダウンロードを、パスワード・APIキー・トークンなしで1つのバックアップファイルに保存します。スマホを替える前や、好みに設定し終えたあとに行ってください。 |
| Restore from backup | General | バックアップファイルを開き、復元する項目を選べるように中身を表示します。 |
| Settings | What to restore | 設定、ブラウザの設定、ブックマーク、更新とリストの選択を復元します。確認後にこのスマホの設定を置き換えます。 |
| Search sources | What to restore | 検索ソースと、どれがオンかを復元します。 |
| Feeds, rules and watched titles | What to restore | フィード、その自動ダウンロードルール、監視中のタイトルを復元します。 |
| Schedule | What to restore | 予約ダウンロードとそのルールを復元します。 |
| Assistant | What to restore | アシスタントの設定を復元します。 |
| Torrents | What to restore | バックアップのトレントを一時停止状態で再追加します。ファイルはバックアップに含まれないため、Maglevは先に保存先フォルダを確認します。 |
| Downloads | What to restore | バックアップのダウンロードを一時停止状態で再追加します。ファイルはバックアップに含まれないため、Maglevは先に保存先フォルダを確認します。 |
| Include stats | General | ダウンロード統計をバックアップに追加します。ダウンロードしたものの名前と取得元のサイトも含まれます。デフォルト：オフ。 |
| Stats | What to restore | バックアップファイルに保存された統計を復元します。ファイルに統計があるときだけ表示されます。 |

## Browser

| オプション | セクション | 説明 |
|---|---|---|
| Bookmarks | Your pages | 保存したページを開きます。検索、名前変更、削除ができます。 |
| Import bookmarks | Your pages | HTMLファイルまたはSafariのZIPからブックマークを追加します。 |
| Export bookmarks | Your pages | ブックマークを、ほかのブラウザが読み込めるHTMLファイルとして保存します。 |
| History | Your pages | 訪れたページを日ごとにまとめて開きます。 |
| General | Browsing | ブラウザの一般設定を開きます：検索エンジン、文字サイズ、ページ、リンク、タブ。 |
| Start page | Browsing | よく訪れるサイトとブックマークのスタートページ設定を開きます。 |
| Privacy and site data | Privacy and safety | プライベートブラウジング、履歴、Cookie、データ消去の設定を開きます。 |
| Ads and pop-ups | Privacy and safety | 広告ブロック、フィルターリスト、許可したサイト、ポップアップの設定を開きます。 |
| Found files and security | More | 見つかったファイルとセキュリティのスイッチを開きます。 |

## Browser · Ads and pop-ups

| オプション | セクション | 説明 |
|---|---|---|
| Ad blocking | Ads | 開いたページの広告とトラッカーをブロックします。デフォルト：オン。ブロックをオフにしないと動かないサイトのときだけオフにしてください。 |
| Allowed sites | Ads | ブロックをオフにして広告とトラッカーを読み込むサイト。ここから削除すると再びブロックされます。 |
| Ask me | Pop-ups and redirects | ポップアップが開く前にカードで確認します。これがデフォルトです。 |
| Always block | Pop-ups and redirects | 確認せずにポップアップとリダイレクトをブロックします。 |
| Always allow | Pop-ups and redirects | 確認せずにポップアップを新しいタブで開かせます。 |
| Sites with their own setting | Pop-ups and redirects | そのサイトだけのポップアップやリダイレクトのルールを設定したすべてのサイト。 |
| Filter lists | Ads | 何をブロックするかを決めるリストを開きます。各リストにスイッチがあります。オン／オフや更新を行うには開いてください。 |
| Blocked pop-ups | Pop-ups and redirects | サイトごとにブロックしたポップアップを一覧表示し、ブロックを解除したり許可したりできます。 |

## Browser · Allowed sites

| オプション | セクション | 説明 |
|---|---|---|
| Search sites | General | アドレスの一部を入力すると許可サイトを絞り込みます。 |
| Blocking on this site | General | このサイトでのブロックがオフになっているサイトで、広告が読み込まれます。ページの⋮メニューからサイトでオフにし、ここから削除すると再びブロックされます。 |

## Browser · Blocked pop-ups

| オプション | セクション | 説明 |
|---|---|---|
| Search sites | General | ブロックしたポップアップの一覧をサイト名またはブロックされたリンクのアドレスで絞り込みます。 |

## Browser · Filter lists

| オプション | セクション | 説明 |
|---|---|---|
| EasyList | Built in | ほとんどのWebサイトの広告をブロックします。デフォルト：オン。 |
| uBlock Origin filters | Built in | EasyListが見逃す広告やポップアップをさらにブロックします。デフォルト：オン。 |
| EasyPrivacy | Built in | サイトをまたいで追跡するトラッカーをブロックします。デフォルト：オン。 |
| uBlock Origin privacy | Built in | リンクに付加された追跡など、より多くのトラッカーをブロックします。デフォルト：オン。 |
| uBlock Origin badware | Built in | 詐欺やマルウェアで知られるサイトをブロックします。デフォルト：オン。 |
| uBlock Origin unbreak | Built in | ページが動き続けるためにサイトが必要とするものを通します。デフォルト：オン。 |
| uBlock Origin quick fixes | Built in | ほかのリストで壊れたサイトに当日中の修正を適用します。デフォルト：オン。 |
| Adblock Warning Removal List | Built in | 一部のサイトが表示する「広告ブロッカーをオフにしてください」の壁を消します。デフォルト：オン。 |
| Maglev fixes | Built in | ほかのリストが見逃すサインインポップアップや「アプリで開く」バナーを捕捉します。デフォルト：オン。 |
| HaGeZi Pro: trackers and telemetry | Built in | DNSブロッカーが捕捉する追跡、テレメトリ、広告サーバーをブロックします。デフォルト：オフ。組み込みリストを超えた範囲が必要な場合にオンにします。 |
| StevenBlack hosts | Built in | 広告とマルウェアのアドレスを含む大規模なhostsリストを追加します。デフォルト：オフ。組み込みリストを超えた範囲が必要な場合にオンにします。 |
| Malware | Malware | uBlock OriginリストのMalwareグループで、詐欺、フィッシング、悪意あるダウンロードを広めるサイト向けです。 |
| Multipurpose | Multipurpose | 広告と追跡サーバーをブロックする汎用hostsリストのMultipurposeグループ。 |
| Annoyances | Annoyances | Cookie通知、ソーシャルウィジェット、ポップアップのオーバーレイを隠すリストのAnnoyancesグループ。 |
| Regions | Regions | 言語別・国別のリストと、そのうち何個がオンかを表示します。 |
| Add list address | Built in | httpsのアドレスから自分のhostsまたはフィルターリストを追加します。サイトや友人からリンクで渡されたリストに使います。 |
| Update now | General | オンのすべてのリストの最新版をダウンロードします。リストが古いと感じるか、ブロックが漏れるときにタップしてください。 |

## Browser · Found files and security

| オプション | セクション | 説明 |
|---|---|---|
| Hide small files in Find videos | Found files | 見つかったファイルの一覧で、1 MB未満の動画・音声と50 KB未満の画像を隠します。デフォルト：オン。 |
| Name found files after the page | Found files | サイトが意味のない名前を付けた場合、見つかったファイルにページにちなんだ名前を付けます。デフォルト：オン。 |
| Show Found button | Found files | Webページの上にFoundボタンを表示します。長押ししてドラッグすると移動でき、Foundはページの⋮メニューにも常にあります。デフォルト：オン。 |
| Use https when possible | Security | ページを開くとき、平文のhttpより先に安全なhttpsのアドレスを試します。デフォルト：オン。 |

## Browser · General

| オプション | セクション | 説明 |
|---|---|---|
| DuckDuckGo | Search engine | デフォルトのエンジン：アドレスではなく単語を入力するとDuckDuckGoで検索します。 |
| Add search engine | Search engine | 検索語の位置に%sを置いて、自分の検索エンジンを最大8個まで追加します。SearXNGやKagiなど一覧にないエンジンに使います。 |
| Google | Search engine | アドレスではなく単語を入力するとGoogleで検索します。 |
| Bing | Search engine | アドレスではなく単語を入力するとBingで検索します。 |
| Brave | Search engine | アドレスではなく単語を入力するとBraveで検索します。 |
| Open links from other apps | Links from other apps | ほかのアプリが開くリンクに対して、Maglevをデフォルトのブラウザにします。デフォルト：オン。オフにすると、Androidが別のブラウザを使うか毎回尋ねます。 |
| Desktop site by default | Pages | サイトにデフォルトでデスクトップ版を要求します。デフォルト：オフ。 |
| Text size | Text size | ページの文字サイズを50%〜200%で設定します。デフォルト：100%。小さいページで文字が読みにくいときに上げてください。 |
| Open links in this group | Tabs | タブが開くリンクをそのタブのグループに入れます。デフォルト：オフ。タブをグループで管理している場合にオンにします。 |
| Dark pages | Pages | Maglevがダークのとき、明るい表示しかないページを暗くします。デフォルト：オン。 |

## Browser · Privacy and site data

| オプション | セクション | 説明 |
|---|---|---|
| Clear browsing data | Cookies and site data | 履歴、Cookie、サイトデータ、キャッシュしたページを、それぞれのチェックボックス付きで消去します。サイトからサインアウトしたいときや容量を空けたいときに使います。 |
| Private browsing | History | 履歴も開いているタブも残さず、ブラウザを離れるときにCookieとキャッシュしたページを消去します。デフォルト：オフ。保存したくない閲覧に使うときにオンにします。 |
| Keep pop-up and ad choices from private tabs | History | プライベートブラウジングが終わったあとも、プライベートタブで行ったポップアップと広告の選択を保持します。デフォルト：オフ。選択を残したいときにオンにします。 |
| Save history | History | このスマホで開いたページを保存します。デフォルト：オン。 |
| Suggest from history | History | 入力中にアドレスバーの下へ一致するページを表示します。デフォルト：オン。 |
| Clear history when Maglev closes | History | Maglevを閉じるときと、次に起動したときに履歴を消去します。デフォルト：オフ。 |
| Clear history | History | 選んだ範囲（直近1時間から全期間まで）の保存済み履歴を削除します。 |
| Block cookies from other sites | Cookies and site data | アドレスバーのサイト以外が設定するCookieを拒否します。デフォルト：オン。 |
| Ask sites not to sell or share my data | Cookies and site data | サイトにデータの販売・共有をしないよう求めるGlobal Privacy Controlシグナルを送信します。デフォルト：オン。 |

## Browser · Sites with their own setting

| オプション | セクション | 説明 |
|---|---|---|
| Block automatic redirects | General | このサイトが自動で別のサイトへ移動させるのを止めます。デフォルト：オフ。どこかへリダイレクトし続けるサイトでオンにします。 |
| Add destination | General | このサイトが自動でもリダイレクトしてよいアドレスを追加します。 |
| Pop-ups | General | このサイトのポップアップを選びます：ブラウザのデフォルト、常に許可、常にブロック。デフォルト：ブラウザのデフォルトを使う。 |
| Add site | General | アドレスを入力したあとに、そのサイト独自の設定を開きます。1つのサイトに独自のポップアップやリダイレクトのルールが必要なときに使います。 |
| Search sites | General | アドレスの一部を入力するとサイト一覧を絞り込みます。 |

## Browser · Start page

| オプション | セクション | 説明 |
|---|---|---|
| Show often visited sites | On a blank tab | 履歴からよく開くサイトを空のタブに表示します。デフォルト：オン。 |
| Show bookmarks | On a blank tab | ブックマークをタイルとして空のタブに表示します。デフォルト：オン。 |

## Debrid services

| オプション | セクション | 説明 |
|---|---|---|
| Debrid services | General | サーバー上でトレントをダウンロードし、直接リンクでファイルを送ってくれる有料Debridサービスを接続します。MaglevはDebridなしでも同じように動作します。 |
| Use debrid | General | トレントを追加するときにDirectかDebridの選択を表示します。デフォルト：オフ。 |
| TorBox | Services | TorBoxのシートを開き、コードでサインインするかAPIキーを貼り付け、切断できます。無料プランはアプリから使えないため、有料プランが必要です。 |
| AllDebrid | Services | AllDebridのシートを開き、PINでサインインするかAPIキーを貼り付け、切断できます。試験的で、有料プランが必要です。 |
| Real-Debrid | Services | Real-Debridのシートを開き、コードでサインインするかAPIトークンを貼り付け、切断できます。試験的で、有料プランが必要です。 |
| Offcloud | Services | Offcloudのシートを開き、APIキーを貼り付け、切断できます。試験的で、有料プランが必要です。 |
| Default for new torrents | Adding torrents | Add torrentが最初に選ぶもの（Directまたは接続済みサービス）を設定します。デフォルト：Direct。 |
| If the service doesn't have it | Adding torrents | サービスがトレントをキャッシュしていない場合の動作を選びます：尋ねる、サービス側で取得する、直接ダウンロードする。デフォルト：尋ねる。 |
| Remove from the service after download | Adding torrents | ファイルがスマホに届いたらDebridアカウントからトレントを削除し、容量を空けます。デフォルト：オン。 |

## Languages

| オプション | セクション | 説明 |
|---|---|---|
| Your languages | Your languages | Maglevが試す言語を優先順に並べます。矢印で順序変更、閉じるボタンで削除します。デフォルト：空、スマホに従う。 |
| All languages | All languages | すべての言語を検索し、タップして一覧に追加します。 |

## Licenses

| オプション | セクション | 説明 |
|---|---|---|
| Read the license | General | Maglevが使うGNU General Public License v3.0の全文をGitHubで開きます。 |
| Built with | General | Maglevが使っているオープンソースプロジェクトとそれぞれのライセンス。タップするとそのページが開きます。 |

## Network

| オプション | セクション | 説明 |
|---|---|---|
| Wi-Fi only | General | モバイルデータ接続中はダウンロードを一時停止します。デフォルト：オフ。 |
| Share on mobile data | General | 完了したトレントがモバイルデータでアップロードを続けられるようにします。オフでは共有はWi-Fiを待ちます。デフォルト：オフ。 |
| Only download over a VPN | General | VPNに接続していない間はダウンロードを一時停止します。デフォルト：オフ。 |
| Advanced | General | ポート、ピア検出、プロキシ、暗号化、IPブロックリストの詳細ネットワーク設定を開きます。 |

## Notifications

| オプション | セクション | 説明 |
|---|---|---|
| Finished-download alerts | General | 完了通知の音とバナーを選ぶAndroidの設定を開きます。 |
| Live progress in status bar | General | Android 16以降で画面の上部にダウンロードの進捗を表示します。この行はMaglevのAndroidのライブ更新設定を開きます。 |
| How downloads look in notifications | General | ダウンロードを1つの概要通知にまとめるか、最大5つまで個別に表示するかを選びます。デフォルト：One summary。 |
| Own notification for big downloads | General | 概要を使っているとき、1 GBを超えるダウンロードに独自の通知を出します。デフォルト：オフ。ダウンロードが1つの概要を使うときだけ表示されます。 |

## OpenSubtitles

| オプション | セクション | 説明 |
|---|---|---|
| Use OpenSubtitles | General | ファイルのフィンガープリントとタイトルでOpenSubtitlesを検索します。APIキーを追加するまではデフォルトでオフです。 |
| Use for automatic subtitles | Today's allowance | 新しい動画の自動字幕検索にOpenSubtitlesのダウンロードを使えるようにします（1日の上限まで）。デフォルト：オフ。 |

## Power

| オプション | セクション | 説明 |
|---|---|---|
| Charging only | General | スマホが充電中だけダウンロードします。デフォルト：オフ。 |
| Pause below | General | バッテリー残量がこの値を下回ったらダウンロードを一時停止します。デフォルト：20%。どの残量でもダウンロードを続けるにはオフにします。 |

## Release notes

| オプション | セクション | 説明 |
|---|---|---|
| Release notes | General | インストールされているバージョンのリリースノートで、見出しごとに1枚のカードです。更新後に何が変わったか確認するために開きます。 |

## Scheduling

| オプション | セクション | 説明 |
|---|---|---|
| Use a schedule | General | スケジュールをオンにし、設定した時刻にルールでダウンロードを一時停止または速度制限します。デフォルト：オフ。下の行に有効なルールまたは次の変化の予定が表示されます。 |
| Only download at night | General | 07:00〜01:00にダウンロードを一時停止し、01:00〜07:00だけ実行するルールを追加します。そのルールが存在するとボタンは消えます。 |
| Add rule | Rules | 新しいルールを開きます。曜日、時間、ダウンロードを一時停止するか速度を制限するかを選びます。シートは毎日09:00〜17:00に一時停止で開くので、保存前に変更してください。 |

## Search sources

| オプション | セクション | 説明 |
|---|---|---|
| Show adult sources | What sources to show | 成人向けソースをオフの下に一覧表示してオンにできるようにします。オフにするとすべての成人向けソースがオフになり、Adultカテゴリも消えます。デフォルト：オフ。 |
| Include adult results in All | What sources to show | 成人向けソースがオンのとき、その結果をAllにも混ぜます。オフではAdultチップの下だけに表示されます。デフォルト：オフ。 |
| Warn about risky sources | What sources to show | 偽物や有害なアップロードで知られるソースの結果に印を付けます。デフォルト：オン。 |
| Clear robot-check passes | What sources to show | サイトごとに保存されたロボットチェックの合格を忘れ、もう一度確認されるようにします。一度合格したあとにだけ表示されます。 |
| Wait for slow sources | How search behaves | 遅いソースをその検索では諦めるまで待つ時間。デフォルト：8秒。 |
| Results per source | How search behaves | 1回の検索で各ソースから最大何件取得するか。デフォルト：50。 |
| Trusted uploaders only | How search behaves | Pirate Bayの一般会員によるアップロードを隠します。デフォルト：オン。 |
| Hide dead torrents | How search behaves | 共有している人のいない結果を除きます。デフォルト：オン。 |
| Show sources for | Show sources for | OnとOffの一覧を、MoviesやTVなど1種類のコンテンツのソースに絞り込みます。デフォルト：All。 |
| Result name lines | Results | 長い結果名がSearchで使える行数。Full nameですべて表示します。デフォルト：2行。 |
| Connect Jackett or Prowlarr | Your own indexer | 自分で動かしているJackettまたはProwlarrサーバーをTorznabソースとして追加し、非公開を含む対応トラッカーを検索できるようにします。 |

## Settings

| オプション | セクション | 説明 |
|---|---|---|
| Stop Maglev | General | 確認後、すべてのダウンロードを止めてMaglevを閉じます。Maglevをもう一度開くまでダウンロードは止まったままです。 |

## Sites that use your account

| オプション | セクション | 説明 |
|---|---|---|
| Add a site | General | ダウンロードにMaglevがサインインを利用できるサイトを追加します。youtube.comのようなアドレスを入力します。 |
| Use a cookies file | General | Cookiesファイルの読み込みを展開します：パソコンでcookies.txtを書き出し、スマホに送って、Maglevのブラウザでサインインできないサイト向けにここで読み込みます。ファイルはこのスマホに暗号化して保存され、バックアップされることはありません。 |

## Speed and sharing

| オプション | セクション | 説明 |
|---|---|---|
| Boost mode | Boost | Wi-Fiとモバイルデータを同時に使ってダウンロードを速くします。デフォルト：オフ。より多くのバッテリーとモバイルデータを使い、上限に達したとき、ローミング中、VPN接続中は止まります。 |
| Mobile data limit | Boost mode | Boost modeが止まるまでに使えるモバイルデータ量を設定します。デフォルト：1 GB。50 MB〜1 TBから選び、上限をオフにするとNo limitになります。 |
| Count data used | Boost mode | モバイルデータの上限を1日ごとと1か月ごとのどちらで数えるか選びます。デフォルト：1日ごと。上限が設定されているときだけ表示されます。 |
| Month starts on | Boost mode | プランの更新日を設定し、月ごとの集計をその日にリセットします。デフォルト：1。上限を月ごとに数えるときだけ表示されます。 |
| Only while charging | Boost mode | スマホが充電されていない間はBoost modeを一時停止します。デフォルト：オフ。 |
| Download limit | Speed | ダウンロード速度を制限するか、No limitのままにします。デフォルト：No limit。 |
| Upload limit | Speed | 共有に使うアップロード速度を制限するか、No limitのままにします。デフォルト：No limit。 |
| Connections per torrent | Speed | 1つのトレントが使えるピア接続数を設定します。デフォルト：60。10〜500の整数を入力します。 |
| Active downloads | Queue | 同時にダウンロードするトレント数を設定します。あふれたトレントはキューで待ちます。デフォルト：3。1〜100の数値を入力します。 |
| Stop a stuck torrent after | Queue | 誰も見つからないトレントをこの時間後に停止し、キューの枠を空けます。デフォルト：10分。時間無制限で待つにはNeverを選びます。 |
| Sharing at once | Queue | 同時に共有する完了済みトレント数を設定します。デフォルト：3。1〜100の数値を入力します。 |
| Stop when done | Queue | 完了したトレントを共有せずに停止します。デフォルト：オフ。下の2つの上限は、独自のオプションで共有を続けるに設定したトレントには引き続き適用されます。 |
| Share until I have uploaded this many times the size | Queue | トレントのサイズのこの倍数をアップロードしたら共有を止めます。デフォルト：×1.5。Unlimitedで比率上限をオフにし、1は1回分の完全なコピーを意味します。 |
| Share for at most | Queue | トレントの共有をこの時間後に止めます。デフォルト：6時間。Unlimitedで時間上限をオフにします。 |

## Stats

| オプション | セクション | 説明 |
|---|---|---|
| Stats | App | Statsを開きます：週、月、年、全期間でダウンロードした内容を、Overview、Cargo、Saved、Speed、Blocker、Recordsで確認できます。 |
| Forget Stats history | App | Statsから記録されたすべてのダウンロード、日、月を削除します。ダウンロードしたファイルは残ります。元に戻せません。 |
| Year in review | App | 12月1日から1月31日まで提供されるYear in reviewカードで、表示内容を選んで共有します。その年に完了したダウンロードが1件以上必要です。 |
| Share year card | App | 表示内容を選んだあと、Androidの共有シートで年カードを画像として共有します。 |
| Keep stats | App | このスマホで新しいダウンロードをStatsに数え続けます。オフで新しい集計を止め、既存のものは忘れさせるまで残ります。デフォルト：オン。 |

## Storage

| オプション | セクション | 説明 |
|---|---|---|
| Download folder | General | 完了したダウンロードの保存先を表示します。デフォルト：Download/Maglev。 |
| Change folder | General | Androidのフォルダ選択画面を開き、別のダウンロードフォルダを選びます。新しいダウンロードはそこへ保存され、既存のファイルはそのまま残ります。 |
| Use default folder | General | デフォルトのダウンロードフォルダに戻します。カスタムフォルダを選んでいるときだけ表示されます。 |
| Sort by type | General | 新しいダウンロードをVideosやMusicなど種類別のフォルダに入れます。デフォルト：オン。 |
| Type folders | Type folders | 種類ごとの保存先フォルダ名を変更します：Videos、Music、Documents、Archives、Apps、Images、Other。Sort by typeがオフの間、行は無効になります。 |
| Saved folders | General | 1つのダウンロードに選んだフォルダで、Save toカードですぐ使えるよう保持されます。1つ削除してもファイルはそのまま残ります。選び直すか一覧を消去するにはどうぞ。 |
| Hide from gallery | General | Maglevのダウンロードをスマホの写真・動画アプリに表示させません。デフォルト：オフ。 |

## Storage · Saved folders

| オプション | セクション | 説明 |
|---|---|---|
| Clear all | General | 確認後、保存済みフォルダの一覧を空にします。ファイルはそのまま残ります。 |

## Subtitle sources

| オプション | セクション | 説明 |
|---|---|---|
| Subtitle sources | General | 各字幕ソースとそのスイッチ、見つける言語、Maglevがオフにした場合のメモ。 |

## Subtitles

| オプション | セクション | 説明 |
|---|---|---|
| Subtitles | General | 動画にFind subtitlesを表示します。オフでは下のすべてのオプションが暗くなり、検索を停止します。デフォルト：オン。 |
| Get subtitles for new videos | General | Maglevが開いている間に、追加した新しい動画の字幕をあなたの言語で取得します。オンにすると動画名がソースに送られるため、先に確認を求めます。デフォルト：オフ。 |
| Languages | Looking for | Maglevが順番に探す言語。Languages画面で設定します。デフォルト：空、スマホに従う。 |
| Hearing impaired | Looking for | 音を説明する字幕をどう扱うか選びます：ほかの字幕の隣に表示する、優先する、避ける。デフォルト：両方表示。 |
| Subtitle sources | Where from | 字幕ソースの一覧を開き、それぞれをオンまたはオフにできます。 |
| OpenSubtitles | Where from | OpenSubtitlesを開き、APIキーを追加し、サインインして1日のダウンロード上限を上げられます。 |
| Subtitle privacy | General | 字幕の検索が動画のファイル名とファイルのフィンガープリントを利用するソースへ送ること、およびFind subtitlesをタップするまで何も送られないことを伝えるメモ。 |

## Tips

| オプション | セクション | 説明 |
|---|---|---|
| Tips | App | Tipsデッキを開きます：話題別の短いハウツーカードを1枚ずつ表示し、止めた場所を記憶します。 |

## Updates

| オプション | セクション | 説明 |
|---|---|---|
| App version | App | このスマホのMaglevのバージョンを表示し、新しいバージョンが分かっている場合はUpdate availableバッジを付けます。 |
| Check for updates | App | GitHubで新しいバージョンを今すぐ確認し、結果をその行の下に表示します。毎日の確認を待ちたくないときに使います。 |
| When an update is found | App | 新しいバージョンが見つかったときの動作を選びます：知らせる、Wi-Fiでダウンロードして確認する、自動でインストールする。デフォルト：Download on Wi-Fi, then ask。 |
| Check for updates another way | App | 通常の署名付きチェックが失敗したとき、GitHubのリリース一覧を直接確認します。通常のチェックが失敗したときだけ使い、Maglevは先に確認し、見つけた内容は何も記憶しません。 |
| Check automatically | App | 1日1回GitHubに最新バージョンを問い合わせます。デフォルト：オン。 |
| Update lists automatically | Lists | フィルターリスト、検索ソース、トラッカーを1日1回更新します。デフォルト：オン。 |
| Filter lists | Lists | 広告・トラッカーのフィルターリストが最後に更新された日時をCheck nowボタン付きで表示します。広告が表示されるかページが壊れて見える場合はCheck nowしてください。 |
| Search sources and trackers | Lists | 検索ソースとトラッカーのリストが最後に更新された日時をCheck nowボタン付きで表示します。検索でソースが欠けるか、トレントがピアを見つけられない場合はCheck nowしてください。 |
| Show new features after updates | App | 更新後に新機能を紹介する短いカードを表示します。デフォルト：オン。 |

## Video sites

| オプション | セクション | 説明 |
|---|---|---|
| Update automatically | Video support | 動画サイトのリーダーをWi-Fiで1日1回バックグラウンド更新します。デフォルト：オン。リーダーが古いと動かなくなるサイトがあります。 |
| Update on mobile data | Video support | 毎日のリーダー更新にWi-Fiだけでなくモバイルデータも使えるようにします。デフォルト：オフ。更新をWi-Fiだけにしたい場合はオフのままにしてください。 |
| Video reader | Video support | リーダーのバージョンと最後の確認をCheck now付きで表示します。その下の行に、最後の確認で更新しなかった理由が表示されます。 |
| When you share a link | General | 動画リンクを共有したときの動作を選びます：カードを表示するか、すぐダウンロードするか。デフォルト：カードを表示。映像品質をAsk each timeにしている場合でも、動画リンクはカードで開きます。 |
| Save as | General | 動画リンクをVideoとAudioのどちらで保存するか選びます。デフォルト：Video。音楽サイトのリンクは常にAudioで始まります。 |
| Audio quality | General | Maglevが取得する最高音質ビットレートを設定します。BestとSmallestが両端です。デフォルト：Best。 |
| Audio format | General | 音声の保存形式を設定します：Best quality、Original、Opus、M4A、MP3。デフォルト：Best quality。 |
| MP3 bitrate | General | MP3保存時のビットレート、または音声に合わせて変化するVariableを設定します。デフォルト：Variable。音声形式がMP3のときだけ表示されます。 |
| Lyrics | General | 見つかれば曲の歌詞を音声ファイルの隣とファイル内に保存します。デフォルト：オン。サイトにない場合、曲名、アーティスト、アルバム、長さがLRCLIBに送られます（非公開動画では決して送りません）。 |
| Video quality | General | Maglevが取得する最大の動画の高さ、またはAsk each timeを設定します。デフォルト：1080p。Maglevはこの高さか、それ以下で最も近い高さを選びます。HDR版が自動で選ばれることはありません。 |
| Sound language | General | 音声トラックが複数ある動画の音声を選びます：Originalまたはスマホの言語。デフォルト：Original。スマホの言語のトラックがなければOriginalになります。 |
| Save extras in the video | General | タイトル、チャンネル、日付、カバー、チャプター、選んだ字幕を保存した動画の中に入れます。デフォルト：オン。字幕は別ファイルとしても保存されます。 |
| Playlists get their own folder | General | プレイリストやアルバムをその名前のフォルダに保存します。デフォルト：オン。 |
| Number files in playlist order | General | プレイリスト内の順番で各ファイルの先頭に番号を付けます（01 - Titleなど）。デフォルト：オン。 |
| Sites that use your account | General | サインインしたサイトを開き、アカウントが必要な動画にMaglevがアカウントを使えるようにします。 |
| Video sites | General | 動画・音楽サイトのリンクのデフォルトで、共有や画質からプレイリスト、リーダーまでを扱います。 |

## Watches

| オプション | セクション | 説明 |
|---|---|---|
| Download from risky sources | General | 危険なソースにしかない新しいコピーについて、監視の通知にDownloadを表示します。オフでは代わりにSearchが開き、コピーに警告が付きます。Warn about risky sourcesがオンのときだけスイッチを操作できます。 |
| Use mobile data | General | この監視がモバイルデータで確認できるようにします。オフならWi-Fi only。デフォルト：オフ。 |
| Check every | General | この監視でタイトルの新しいコピーを確認する頻度。デフォルト：6時間。 |
| Watches | General | 監視の一覧で、それぞれにフィルター、最後の確認、最後の新着コピー、PauseとDeleteがあります。タイトルを検索してWatchをタップすると追加できます。 |
