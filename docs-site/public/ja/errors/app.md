# アプリ起動時のエラーメッセージ

_Maglevに「ダウンローダーが起動しませんでした」と表示されたときのエラーを解決します。ネイティブライブラリの不足、空き容量の不足、Androidの起動失敗が原因です。_

Maglevがダウンローダーを起動できないときに表示されるメッセージです。

関連：[ダウンローダーが起動しない](/maglev/docs/troubleshooting/app-wont-start)

## メッセージ

### The downloader didn't start

アプリのネイティブダウンローダー部分の読み込みに失敗しました。

**対処：** **Start the downloader**をタップしてください。繰り返す場合は、スマホに合ったAPKを再インストールしてください。

関連：[ダウンローダーが起動しない](/maglev/docs/troubleshooting/app-wont-start)

コード：ENGINE_UNAVAILABLE

### The downloader isn't running

Maglevが、ダウンローダーの起動完了前に転送を追加しようとしました。

**対処：** **Start the downloader**をタップして、もう一度試してください。

関連：[ダウンローダーが起動しない](/maglev/docs/troubleshooting/app-wont-start)

コード：NOT_INITIALIZED
