# リンクとファイルのエラーメッセージ

_Maglevで、直接ファイルリンク、クラウド共有リンク、HLSとDASHのストリーム、期限切れのダウンロード、ブロックされたサーバー応答に関するエラーを解決します。_

直接ファイルリンク、クラウド共有リンク、ストリームをダウンロードするときに表示されることがあるメッセージです。

関連：[ファイル、リンク、一括追加](/maglev/docs/guides/files-and-links)

## メッセージ

### The server returned an error

ウェブサイトがファイルの代わりにエラーコードを返しました。

**対処：** あとでもう一度試すか、Maglevのブラウザでリンクを開いて、移動していないか確認してください。

コード：HTTP_STATUS

### This link needs a sign-in

このファイルをダウンロードするには、サーバーがアカウントまたはログインを求めています。

**対処：** ブラウザでページを開いてログインし、サイトが提供していれば新しいダウンロードリンクをコピーしてください。

コード：AUTH_REQUIRED

### The site refused this link

サーバーがダウンロード要求をブロックしました。

**対処：** Maglevのブラウザでページを開き、そこからダウンロードを開始してください。

コード：LINK_REFUSED

### This download link expired

一時的なダウンロードリンクは、しばらくすると使えなくなります。

**対処：** **Update link**をタップして新しいリンクを貼り付けるか、**Start over**で最初からダウンロードしてください。

コード：LINK_EXPIRED

### The file changed on the server

このリンク先のファイルは、Maglevがダウンロードを開始したときのものと異なります。

**対処：** **Start over**をタップして、新しいコピーをきれいにダウンロードしてください。

コード：FILE_CHANGED

### Not a file

リンクが、ダウンロードできるファイルではなくウェブページを開きました。

**対処：** Maglevのブラウザで開き、ページ上のファイルまたは動画を探してください。

コード：NOT_A_FILE

### File check failed

ダウンロードしたファイルが、期待されるチェックサムと一致しませんでした。

**対処：** もう一度ファイルをダウンロードしてみてください。

コード：CHECKSUM_MISMATCH

### Download stopped responding

長い間データが届かなかったため、Maglevは転送を一時停止しました。

**対処：** 接続を確認して**Resume**をタップしてください。

コード：STALLED

### Link tried to reach your local network

Maglevは、自宅ネットワーク上の機器を指すリダイレクトをブロックしました。

**対処：** もう一度試す前に、リンク元を確認してください。

コード：LOCAL_REDIRECT

### Link blocked

Maglevはこのアドレスを開くこと、ダウンロードすることを拒否しました。

**対処：** リンクが`http://`または`https://`で始まるか確認してください。

コード：BLOCKED

### This share link isn't supported

Maglevはこの種のクラウド共有リンクを自動で読み取れません。

**対処：** Maglevのブラウザで開き、ファイルを直接ダウンロードしてください。

コード：SHARE_UNSUPPORTED

### This share link is private

ファイルまたはフォルダは、ログインしているユーザーだけに制限されています。

**対処：** 閲覧権限があることを確認するか、ブラウザで開いてください。

コード：SHARE_PRIVATE

### Too many requests to this cloud site

クラウドホストが、このリンクからのダウンロードを一時的に制限しました。

**対処：** しばらく待って**Resume**をタップしてください。

コード：SHARE_RATE_LIMITED

### Protected stream

この動画または音声のストリームはDRM保護されているため保存できません。

**対処：** MaglevはDRM保護を回避しません。

コード：STREAM_PROTECTED

### Stream format isn't supported

Maglevはこのストリーム形式を保存できません。

**対処：** 別の画質を試すか、Maglevのブラウザでページを開いてください。

コード：STREAM_UNSUPPORTED

### Couldn't combine video and sound

両方の部分はダウンロードできましたが、1つのファイルに結合できませんでした。

**対処：** 別の画質を試すか、ストレージの空き容量を増やしてください。

コード：MUX_FAILED

### No app can open this file

このファイル形式を扱えるアプリが、スマホにインストールされていません。

**対処：** ファイルマネージャーでファイルを探すか、開けるアプリをインストールしてください。

コード：NO_APP
