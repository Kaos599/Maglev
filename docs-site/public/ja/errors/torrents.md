# トレントのエラーメッセージ

_Maglevでトレントやマグネットリンクを追加またはダウンロードするときのエラーを解決します。無効なリンク、トラッカーの失敗、応答しないピアについても説明します。_

マグネットリンクや`.torrent`ファイルを追加するとき、またはトレントの実行中に表示されることがあるメッセージです。

関連：[トレントとマグネットリンク](/maglev/docs/guides/torrents) · [速度、キュー、共有](/maglev/docs/guides/speed-and-seeding)

## メッセージ

### That link is not a valid torrent

マグネットリンクまたは`.torrent`ファイルが不完全か、読み取れません。

**対処：** マグネットリンク全体をコピーするか、`.torrent`ファイルをダウンロードし直してください。

コード：INVALID_SOURCE

### Couldn't read that file

`.torrent`ファイルを開くことも解析することもできませんでした。

**対処：** `.torrent`ファイルをダウンロードし直し、Maglevに共有するかMaglevで開いてください。

コード：FILE_UNREADABLE

### Already in your list

このトレントはすでにTransfersにあります。

**対処：** 追加し直すのではなく、Transfersから開いてください。

コード：DUPLICATE

### No peers answered with the file list

Maglevはこのトレントを共有している人からのファイル一覧を待ちましたが、誰も応答しませんでした。

**対処：** 数分間そのまま実行し、ネットワークまたはVPNを確認するか、ピアの多いトレントを試してください。

コード：METADATA_TIMEOUT

### Tracker problem

トラッカーが応答しないか、エラーを返しました。

**対処：** トレントは他のトラッカーやDHTからでもピアを見つけられます。詳細は**Trackers**タブで確認してください。

コード：TRACKER

### Files are missing

ダウンロードしたファイルがMaglevの外で移動、名前変更、または削除されました。

**対処：** 元に戻した場合は**Recheck**をタップするか、トレントを削除してください。

コード：FILES_MISSING
