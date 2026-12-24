---
title: "スマホにすでにあるファイル"
description: "トレント、リンク、動画のファイルがすでにダウンロードフォルダにあるときMaglevが確認することと、それぞれの選択肢で何が起こるかを説明します。"
sidebar:
  order: 17
---

<div class="maglev-tldr">
  <strong>要点：</strong>同じ名前のファイルがすでにフォルダにあるとき、Maglevは先にそれらを表示し、何かを変更する前に確認します。
</div>

トレント、リンク、動画を追加したときにフォルダに同じ名前のファイルがすでにあると、Maglevは書き込む前に調べます。最初の件数は名前とサイズから割り出し、ファイルの中身は確認するときだけ読み取ります。

## 「ファイルがすでにある」シート

トレントの場合は、**5 files already here**と**4.2 GB of 21.4 GB**のような行が表示されます。3つの選択肢があります：

- **Continue**はあるファイルを確認し、一致する部分をすべて保持します。
- **New folder**は別の場所にトレントを追加し、古いファイルには手を付けません。
- **Not now**はシートを閉じます。トレントは**Needs your choice**の表示で待ち、**Choose folder**でシートを再び開けます。リンクや動画はカードに**Already here · choose**と表示されて待ちます。

MaglevはAndroidのフォルダ選択画面を通して別のアプリのファイルにアクセスします。以前のインストールのファイルは別のアプリのもので、Android 11以降ではフォルダを許可する必要があります。**Continue**でこの選択画面が開きます（許可済みのフォルダがすでにその場所を含んでいれば開きません）。Maglevはその権限で各ファイルを読み、コピーし、コピーを確認してから入れ替えます。以前のインストールが作ったファイルはそのまま残るため、Maglevは別のフォルダを求めます。

## ファイルの確認

ページには**2.6 GB of 4.2 GB checked**のようなバーとともに**Checking files**が表示されます。もともとあったファイルごとに行ができ、**Ready**、**Different**、**Checking**、**Waiting**のいずれかになります。**Not here**のファイルは1つの行にまとめて数えます。**Cancel**は進行中のコピーを破棄し、元ファイルはそのまま残し、すでに引き継いだファイルは保持します。

コピーが収まらない場合は、**Not enough space · 3.1 GB more**のような理由とともに**Can't use these files**が表示され、**New folder**または**Not now**を選べます。

## ファイルが異なる場合

ファイルはあったものの何も一致しないとき、シートはそれらを一覧表示し、**2 files are different**と表示します。選べるのは：

- **Skip them**はファイルをそのまま残し、**Skip**と表示します。ほかはすべてダウンロードされます。
- **Replace**はスマホから削除して、もう一度ダウンロードします。
- **New folder**は別のフォルダにトレントを追加します。

異なるファイルがあなたの答えなしに上書きされたり削除されたりすることはありません。Maglevが引き継いだ名前で別のアプリが再びファイルを作った場合、Maglevは自分のコピーをその隣に保存し、シートに**Maglev's copy is saved as ...**と表示します。

リンクや動画も同じです：**Already downloaded**または**Same name already here**で**Keep file**か**Download again**、**Part already here**で**Continue**か**Start over**を選びます。**Download again**は新しい名前でコピーを保存します。

## ファイルの優先度：First、Normal、Skip

トレントのFilesタブでファイルを選択するか、完了していないファイルをタップし、**First**、**Normal**、**Skip**を選びます。

- **First**はほかのファイルより先に取得します。順番が早くなるだけで、速度が上がるわけではありません。
- **Normal**は残りと同じくトレントの順番でダウンロードします。
- **Skip**はファイルをスマホに残したままダウンロードを止めます。**Remove**で削除します。

変更はすぐに反映されます。完了したファイルはスキップできません。Maglevはその旨を伝え、**Remove**を案内します。少なくとも1つのファイルは選択されたままにしておく必要があります。

## ファイルを削除する

選択バーにある**Remove**、またはファイルのシートにある**Remove file**は、まず**Remove 2 files?**と確認し、**Deletes 1.4 GB from your phone and stops downloading them. Other files keep going.**と表示します。これはデータを削除し、元に戻せません。トレントはTransfersに残り、そのファイルはスキップされた状態になります。

ダウンロード全体の削除は別です：完了したダウンロードでは**Remove (keep file)**か**Remove and delete file**を選び、さらに**Delete the file?**と確認されます。トレントでは**Remove from list**か**Delete with files**を選びます。

## Recheck

完了したトレントのファイルがディスク上で変わったとき、Maglevはトレントを保留し、**Files were changed after downloading. Recheck before sharing them?**と**Recheck**、**Stop sharing**を表示します。**Recheck**はすべてのピースをもう一度確認し、一致しなくなったピースは再ダウンロードされ、保留が解除されます。Maglevの外でファイルが削除された場合の脱出方法でもあります：見つからないファイルは再ダウンロードされます。**More options** → **Fix problems…** → **Recheck files**からも使えます。確認の実行中、ファイルの移動中、SDカードがないときは無効になります。
