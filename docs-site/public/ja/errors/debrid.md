# Debridのエラーメッセージ

_TorBox、AllDebrid、Real-Debrid、Offcloudでトレントを送るときに表示されるエラーを解決します。APIキー、期限切れのプラン、失敗したジョブについても説明します。_

Debridサービスがトレントを停止または拒否したときに表示されるメッセージです。停止したジョブはどれも、直接ダウンロードに切り替えられます。メッセージでは例としてTorBoxを使っていますが、お使いのサービスではその名前が表示されます。

関連：[Debridサービス](/maglev/docs/guides/debrid)

## メッセージ

### TorBox signed you out

続けるにはもう一度ログインしてください。

コード：DEBRID_SIGN_IN

### TorBox wants to confirm this sign-in

TorBoxから届いたメールを開いてから、もう一度試してください。

コード：DEBRID_CONFIRM

### TorBox has closed this account

接続を解除するか、代わりに直接ダウンロードしてください。

コード：DEBRID_ACCOUNT_CLOSED

### Your TorBox plan doesn't allow this

代わりに直接ダウンロードしてください。

コード：DEBRID_PLAN

### Your TorBox plan can't be used from apps

直接ダウンロードするか、有料のTorBoxプランに切り替えてください。

コード：DEBRID_PLAN_NO_APPS

### Too big for your TorBox plan

このトレントはTorBoxプランのサイズ上限を超えています。代わりに直接ダウンロードしてください。

コード：DEBRID_TOO_LARGE

### Your TorBox account is full

実行中のダウンロードがすべて使用中です。1つ終わったらもう一度試してください。

コード：DEBRID_LIMIT

### You've used today's TorBox download allowance

あとでもう一度試すか、直接ダウンロードしてください。

コード：DEBRID_QUOTA

### TorBox isn't answering

Maglevが自動で再試行します。

コード：DEBRID_UNAVAILABLE

### TorBox couldn't fetch this torrent

共有している人がいない可能性があります。

コード：DEBRID_FAILED

### TorBox refused this torrent

代わりに直接ダウンロードしてください。

コード：DEBRID_REFUSED

### TorBox doesn't allow this network

VPNをオフにするか、別のネットワークを試してください。

コード：DEBRID_NETWORK_REFUSED

### This torrent is no longer on TorBox

TorBox側で削除されました。

コード：DEBRID_GONE

### This was sent with another TorBox account

今使っているアカウントで送り直してください。

コード：DEBRID_OTHER_ACCOUNT

### TorBox had a problem

問題が発生しました。もう一度試すか、直接ダウンロードしてください。

コード：DEBRID_UNKNOWN
