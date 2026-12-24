---
title: "転送とキューの管理"
description: "Android版MaglevのTransfersカードに表示される内容と、フィルター、並べ替え、一時停止、再開、再試行、順序変更、キュー追加、削除の方法を説明します。"
sidebar:
  order: 18
---

<div class="maglev-tldr">
  <strong>要点：</strong><strong>Transfers</strong>タブにすべてのダウンロードとトレントが並びます。絞り込み、並べ替え、スワイプ、選択、すべて一時停止、あとで開始するもののキュー追加ができます。
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/transfers-01-empty.webp" alt="セットアップ直後のTransfersタブ：空の一覧と、Add a link、Open a .torrent file、SearchとBrowserのショートカット。" width="540" height="1200" loading="lazy" />
</figure>

**Transfers**タブは、追加したすべてのもの（トレント、リンクのダウンロード、Debridジョブ）を1つの一覧に表示します。カードをタップするとそのページが開きます。

## カードに表示されるもの

各カードには名前、プログレスバー、1行のステータスが表示されます。

ステータス行の左側には何が起きているかが表示され、必要な間はパーセントも付きます。右側には1つの値（データが流れている間は速度、それ以外は届いた量（**320 MB of 2.1 GB**）、その次にサイズ、なければダッシュ）が表示されます。

カードのボタンは、今に合った操作を1つだけ示します：**Pause**、**Resume**、**Open**、**Retry**、**Keep trying**、**Choose folder**、**Change in Settings**。ダウンロード中に再生できるファイルには**Play**ボタンが表示されます。

## ステータスの言葉の意味

- **Downloading**：データが届いています。残り時間が分かる場合、代わりに**12 min left**と表示されます。
- **Connecting to peers**：まだ何も届いていません。ピアに接続すると**Connected to N peers, waiting for data**と表示されます。
- **Waiting for peers**：少しデータは届きましたが、今は何も届いていません。
- **Done · Seeding**：すべてのファイルが揃い、ほかの人と共有しています。右側にはアップロード速度が表示されます。一時停止するか共有上限で止まるまで共有します。
- **Paused**：自分で一時停止したか、ルールで保留されています。行には理由（**Waiting for Wi-Fi**、**Storage full**、**Queued · 3 at a time**、**Paused by your schedule**、**Sharing waits for Wi-Fi**）が表示されます。対応する設定がある場合、カードのボタンでそれを開けます。
- **Done**、または**Done in 2 min 41 s**：ダウンロードが完了しました。
- **Can't reach anyone right now.**のようなエラーの行は、何か問題が起きたことを示します。ボタンは次の手順（多くの場合**Retry**）を用意します。

カードには、保存済みファイルの確認中に**Checking**、マグネットリンクの読み取り中に**Getting info**、完了したファイルをフォルダへ移動中に**Moving files**と表示されることもあります。

## 絞り込み、並べ替え、検索

チップは**All**、**Downloading**、**Seeding**、**Paused**、**Done**、**Errors**で、それぞれ件数が出ます。ファイルがMaglevの外で削除された完了済みトレントは、修正するまで**Done**ではなく**Paused**の下で待ちます。

並べ替えボタンは**Sort by**を開き、**Name**、**Progress**、**Download speed**、**Upload speed**、**ETA**、**Size**、**Date added**、**Recent activity**、**Ratio**を**Ascending**または**Descending**で並べます。デフォルトは**Recent activity**で、新しい順です。検索ボタンは名前で一覧を絞り込みます。

## 一時停止、再開、削除

- カードを右にスワイプすると一時停止または再開します。パネルにはボタンと同じ操作だけが並びます。
- トレントやリンクのダウンロードを左にスワイプすると一覧から削除します。ファイルはスマホに残り、通知は5秒間（Androidのアクセシビリティのタイムアウトがより長い場合はそれだけ）**Undo**を提供します。Debridジョブでは代わりにRemoveシートが開きます。
- カードを長押しして選択し、さらにほかのカードをタップします。ヘッダーには件数、すべて選択、閉じるボタンが表示されます。下部のバーには**Pause**、**Resume**、**Delete**があります。

**Delete**はファイルの扱いを尋ねます。**Keep files**は一覧から転送を削除し、Undoを提供します。**Delete files**は再度確認してサイズを示し、端末から完全に削除します。何もダウンロードされていなかった場合は**Remove**だけが表示されます。Debridジョブはサービスからも削除されるため、Undoはありません。

スワイプは**Settings → Appearance → Swipe to pause or remove**でオフにできます。スクリーンリーダーには引き続きカードの操作（Removeを含む）が提供されます。

## 完了済みの消去とメニュー

**Done**フィルターでは、完了した転送の件数の隣に**Clear finished**ボタンが表示されます。**More**メニューにも**Clear finished…**があります。完了した転送は一覧から消え、まだシード中のものは停止し、ファイルは端末に残ります。

同じメニューには次があります：

- **Open download folder**：ダウンロードをファイルアプリで表示します。
- **Pause all**と**Resume all**：通知と同じ操作です。**Resume all**は**Not started**の行には触れません。そのグループには**Start all**があります。
- **Show hidden messages (N)**：一覧の上のバーでメッセージをスワイプして隠せます。これを押すと隠したメッセージが戻ります。

## キュー

**Add to queue**は開始せずにダウンロードを追加します。一時停止かつ未開始の表示で待ち、**View**付きの通知でTransfersへ移動できます。

未開始の行は上部の**Not started · N**の下に並びます。**Start all**は表示順に1つずつ開始し、結果を伝えます：**Started 3.**、**2 wait for free space.**、**Couldn't start 1.**

キューは、**Settings → Speed and sharing**の**Active downloads**（同時に実行する転送数）とは別です。あふれたものは**Queued · 3 at a time**と表示され、枠が空くと自分で開始します。**Not started**の下の行は、枠ではなくあなたを待っています。
