# ストレージのエラーメッセージ

_Maglevの空き容量不足、SDカードのFAT32 4 GB制限、見つからないフォルダ、読み取り専用のパス、Androidの権限に関するストレージエラーを解決します。_

ファイルの保存、空き容量、SDカード、フォルダの権限に関するメッセージです。

関連：[ファイルの保存先](/maglev/docs/guides/storage-and-folders)

## メッセージ

### Storage full

スマホにこのダウンロードに必要な空き容量がありません。

**対処：** ストレージの通知から空き容量を増やすか、古いファイルを削除してから再開してください。

関連：[ファイルの保存先](/maglev/docs/guides/storage-and-folders)

コード：DISK_FULL

### Can't save to this folder

Androidが、選択したダウンロードフォルダへのMaglevのアクセスを取り消しました。

**対処：** **Pick folder again**をタップしてフォルダを選んでください。

関連：[ファイルの保存先](/maglev/docs/guides/storage-and-folders)

コード：PERMISSION

### Storage isn't available

選択したフォルダまたはSDカードがマウント解除されているか、切断されています。

**対処：** SDカードを挿し直すか、**Pick folder again**をタップして`Download/Maglev`に戻してください。

関連：[ファイルの保存先](/maglev/docs/guides/storage-and-folders)

コード：STORAGE_UNAVAILABLE

### File is too large for this storage

古いFAT32のSDカードは、4 GBを超える単一ファイルを保存できません。

**対処：** 代わりに内部ストレージ（`Download/Maglev`）に保存してください。

関連：[ファイルの保存先](/maglev/docs/guides/storage-and-folders)

コード：FILE_TOO_LARGE

### Couldn't copy file to your folder

ダウンロードは完了しましたが、Maglevが選んだフォルダに移動できませんでした。

**対処：** 空き容量とフォルダの権限を確認してから、**Retry**をタップしてください。

コード：COPY_FAILED
