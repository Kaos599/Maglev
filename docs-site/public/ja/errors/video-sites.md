# 動画サイトのエラーメッセージ

_Maglevが動画サイトを読み取るときやダウンロードするときのエラーを解決します。未対応のリンク、ログインの求め、レート制限、ブロックされた動画が対象です。_

動画リンクを確認またはダウンロードしているときにMaglevが表示したメッセージを探してください。

関連：[動画と音声](/maglev/docs/guides/video-and-audio) · [アカウント限定動画にログインする](/maglev/docs/guides/sign-in)

## メッセージ

### No video Maglev can read here. Open it in Maglev's browser to find the video.

Maglevの動画リーダーが、このリンク上に対応する動画を認識できませんでした。

**対処：** Maglevの**Browser**タブでリンクを開き、動画を再生して**Find videos**を確認してください。

コード：SITE_NOT_SUPPORTED

### This site only shows this video to people who are signed in.

サイトがこの動画をアカウント確認の背後に隠しています。

**対処：** **Settings → Video sites → Sites that use your account**でログインしてから、もう一度試してください。プライベートタブはアカウントのCookieを送信しません。

コード：SITE_NEEDS_LOGIN

### Couldn't read this video. Try again.

Maglevがこのサイトから動画の詳細を読み取りきれませんでした。

**対処：** **Try again**をタップしてください。それでも失敗する場合は、**Settings → Video sites → Update now**を実行してください。

コード：SITE_FAILED

### There's no video in this post. Open it in Maglev's browser to see it.

このリンクは、ダウンロードできる動画のない投稿（たとえばテキストや画像だけ）を指しています。

**対処：** Maglevの**Browser**タブでページを開き、内容を確認してください。

コード：SITE_NO_VIDEO

### The site offers it in a way Maglev can't save yet. Open it in Maglev's browser to look for another copy.

サイトが提供した動画形式は、現在のMaglevでは保存できないものだけでした。

**対処：** **Settings → Video sites**で動画サポートを更新するか、Maglevの**Browser**タブでページを開いてください。

コード：SITE_NO_FORMAT

### Video sites aren't available in this build.

このMaglevのビルドでは、動画サイトのサポートがないか無効になっています。

**対処：** [Maglevをインストール](/maglev/docs/start/install)から公式リリースのAPKをインストールしてください。

コード：VIDEO_SITES_UNAVAILABLE

### Video support still runs the version that came with the app, and sites refuse it. Maglev gets the new one by itself on Wi-Fi, or tap Update now.

内蔵の動画リーダーが、サイトが現在要求するバージョンより古くなっています。

**対処：** Wi-Fiに接続してMaglevの自動更新を待つか、**Settings → Video sites**で**Update now**をタップしてください。

コード：VIDEO_SITES_OUTDATED

### This site sends the video in small pieces. Open it in Maglev's browser, play it, then tap the video in Find videos.

このサイトは、1つの直接ファイルではなく、小さなストリームの断片として動画を送ってきます。

**対処：** Maglevの**Browser**タブでページを開いて再生し、**Find videos**内の動画をタップしてください。

コード：SITE_STREAM_ONLY

### The site locks this video, so Maglev can't save it.

この動画はDRM保護されているため保存できません。

**対処：** MaglevはDRM保護を回避しません。

コード：SITE_PROTECTED

### It may be private, removed or blocked where you are.

動画が非公開、削除済み、またはお住まいの地域でブロックされている可能性があります。

**対処：** ブラウザでリンクを開き、まだ公開されていて利用できるか確認してください。

コード：SITE_UNAVAILABLE

### Try again once it's out.

この動画またはプレミア公開はまだ始まっていません。

**対処：** 公開されるまで待ってから、もう一度試してください。

コード：SITE_UPCOMING

### Maglev can save it once the stream has ended.

これは現在進行中のライブ配信です。

**対処：** 配信が終わるまで待ってから、もう一度試してください。

コード：STREAM_LIVE

### It's empty, or every video in it is private or removed.

プレイリストに、Maglevが読み取れる公開動画がありません。

**対処：** ブラウザで、プレイリストが公開されていて動画が含まれているか確認してください。

コード：PLAYLIST_EMPTY

### The site didn't answer in time. Try again.

ウェブサイトの応答に時間がかかりすぎました。

**対処：** インターネット接続を確認して**Try again**をタップしてください。

コード：READ_TIMEOUT

### Maglev doesn't read video from addresses on your own network.

Maglevは自宅ネットワーク上のアドレスから動画ページを取得しません。

**対処：** 公開されたインターネットのリンクを使ってください。必要であればローカルアドレスを直接開いてください。

コード：LAN_ADDRESS

### Snapchat isn't working right now. Maglev updates its video reader on its own, so try again later.

Snapchatがサイトを変更したため、現在リーダーが読み取れません。

**対処：** Maglevの動画サポートの自動更新を待ってから、あとでもう一度試してください。

コード：SITE_SNAPCHAT_DOWN

### Snapchat stories and profiles can't be saved.

Snapchatのストーリーとプロフィールには対応していません。

**対処：** 代わりにSpotlightの動画への直接リンクを試してください。

コード：SITE_SNAPCHAT_STORY

### Your account can't watch this video. It may be for members only or private.

ログイン中のアカウントに、この動画を視聴する権限がありません。

**対処：** ブラウザで、お使いのアカウントが再生できるか確認してください。

コード：SITE_SIGN_IN_REFUSED

### YouTube blocked this video even with your account. Signing in again won't help. Try again later.

アカウントにログインしていても、サイトが要求をブロックしました。

**対処：** 別のネットワークを試すかVPNをオフにしてから、再試行してください。

コード：SITE_BLOCKED_WITH_SIGN_IN

### YouTube is limiting your account or connection for up to an hour. Try again later.

サイトが、アカウントまたはネットワークからの要求を一時的に制限しました。

**対処：** しばらく待ってから試すか、VPNをオフにしてください。

コード：SITE_RATE_LIMITED

### Turn off private browsing to use your account. On this phone, turning it off also signs you out of every site in Maglev's browser.

プライベートブラウジングのタブは、アカウントのCookieを送信も保存もしません。

**対処：** 通常のタブを使うか、**Settings → Video sites → Sites that use your account**を使ってください。

コード：SIGN_IN_PRIVATE

### Maglev's browser can't share its sign-in on this phone.

Maglevは内蔵ブラウザでこのサイトへのログインを完了できませんでした。

**対処：** 提供元を信頼できる場合に限り、**Settings → Video sites → Sites that use your account**でCookieファイルをインポートしてください。

コード：SIGN_IN_BROWSER_UNSUPPORTED

### This site only shows this video to people who are signed in.

このサイト用の保存済みログインセッションが見つかりませんでした。

**対処：** **Settings → Video sites → Sites that use your account**でログインしてください。

コード：SIGN_IN_MISSING

### Maglev can't open the cookies file you imported any more.

選択したCookieファイルを読み取れませんでした。

**対処：** 有効なCookieの`.txt`ファイルを選んで、もう一度試してください。

コード：SIGN_IN_FILE_UNREADABLE

### Maglev couldn't use your account just now. Try again.

現在、アカウントのログイン機能を利用できません。

**対処：** Maglevを再起動するか、アプリのアップデートを確認してください。

コード：SIGN_IN_UNAVAILABLE

### Connect to the internet, then try again.

Maglevは現在の接続ではサイトに到達できませんでした。

**対処：** Wi-Fi、モバイルデータ、VPNを確認して**Try again**をタップしてください。

コード：NETWORK

### YouTube needs a part of Maglev that doesn't run on this phone. Reinstalling Maglev may fix it.

このサイトのページを読み取るために必要なヘルパーが予期せず停止しました。

**対処：** もう一度試し、**Settings → Video sites**で動画サポートを更新してください。

コード：SITE_JS_ENGINE_FAILED

### This site isn't letting Maglev read this page right now. Open it in Maglev's browser instead.

コード：SITE_BLOCKS_READER
