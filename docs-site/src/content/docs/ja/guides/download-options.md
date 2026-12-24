---
title: "動画のダウンロードオプション"
description: "動画リンク1本のDownload optionsにあるすべての選択肢：保存する種類、画質、音声形式、字幕、ファイル名、保存先フォルダを説明します。"
sidebar:
  order: 4
---

<div class="maglev-tldr">
  <strong>要点：</strong><strong>Download options</strong>には、動画1本分のすべての選択肢（保存する種類、画質、音声形式、字幕、名前、フォルダ）があります。
</div>

**Download options**は、動画リンク1本に関するすべての選択肢をまとめた画面で、クイックカードの**More options**またはリンクそのものから開きます。Maglevはページを読み取り、提供されているものだけを表示します。クイックカードについては[動画と音声](/maglev/docs/guides/video-and-audio)をご覧ください。

## 保存するもの

一覧の上のスイッチで保存するものを選びます：**Video**は映像と音声、**Audio**は音声だけ、**Photo**は投稿の写真、**All**は投稿内のすべての写真と動画を保存します。ページにある種類だけが表示されます。音楽リンクは**Audio**、写真の投稿は**Photo**、写真と動画の投稿は**All**で開きます。

## 動画の画質

**Video**では、各行がサイトの提供する画質1つで、**1080p · 252 MB**のように表示されます。そのままのサイズはサイトの数値で、**~**はビットレートと長さからの推定を示します。HDR版は独自の行（**1080p HDR**）になります。MaglevはVideo quality設定に基づいて標準の行を自動で選びます。

## 音声と形式

**Audio**では、**Sound quality**がページの提供する音声のみのファイルをビットレート別に表示します：**160 kbps · Best · 4.1 MB**、**Lossless (FLAC) · 31 MB**、ビットレート不明時は**Audio · 3 MB**。複数ある場合、一番上が**Best**、一番下が**Smallest**と表示されます。

**Format**は保存される形式を選びます：**Best quality**、**Original**、**Opus**、**M4A**、**MP3**。**Best quality**は最良の音声をそのまま保存します：OpusはOpusのまま、AACはM4Aになり、MP3、FLAC、WAVはそのまま残ります。**Original**はサイトのファイルをそのまま保持します。**Opus**と**M4A**はページにその音声があるときだけ表示され、設定の形式が提供されていない場合は、Maglevが再生できる最も近い形式を選んでその旨を表示します。

**MP3 bitrate**は**MP3**のときだけ表示されます：**Variable**、**320 kbps**、**256 kbps**、**192 kbps**、**128 kbps**、**96 kbps**。**Variable**は音声に合わせて変化し、元より高い固定ビットレートは「高品質」ではなく「サイズが大きい」と注記されます。Opusについては、一部のカーオーディオや古いプレーヤーで再生できないことを警告する行があります。

音声のみのファイルがない場合、**Audio**には**Audio only**の行が1つ表示され、音声は動画から取り出されます。その場合**Format**は**M4A**と**MP3**を提供します。

## 音声言語

**Video**では、**Sound**セクションに音声の選択肢があります。**Sound language**は音声トラックが複数あるときに表示され、タップするとシートで選べます。**Sound quality**は音声に複数のバージョンがありファイルに保持される場合に表示され、**Normal**や**Small**などのチップが並びます：**Normal**はより多くの音声を保ち、**Small**は容量を節約します。**Audio**には代わりに独自の**Sound quality**の行があります。

## 字幕

**Subtitles**はサイトが字幕を提供している場合に**Video**に表示されます。**Save subtitles**はオンにするまでオフで、選んだ言語ごとに動画の隣へ別ファイルとして保存されます。[Settings → Video sites](/maglev/docs/settings#video-sites)で**Put subtitles, cover and chapters in the video**をオンにしている場合、結合された動画にもファイル内に含まれます。**Languages**で**Subtitle languages**シートが開き、サイト自身のトラック、次に間違いを含むことがある**Made automatically**のトラックが並びます。好きなだけチェックして**Done**をタップします。Downloadは少なくとも1つ選ばれるまで待ちます。

## ファイル名とフォルダ

**File name**は保存されるファイルの名前で、拡張子が入力欄の末尾に表示されます。Maglevは動画のタイトルと選んだ行から名前を提案します。自分で入力した名前は画質を変えても残ります。スラッシュを含めず、空の場合は入力してください。**Photo**と**All**では、各項目が投稿内の順番を番号として持ちます。**Save to**はファイルの保存先（デフォルトフォルダ、VideosやMusicなどの種類別フォルダ、または選んだフォルダ）を表示し、選んだフォルダは次回のために保存済みフォルダに残ります。

## プレイリストのフォルダと番号付け

プレイリストのリンクはこの画面ではなく**Choose videos**を開きます。そこで[Settings → Video sites](/maglev/docs/settings#video-sites)の2つの設定が決まります：**Playlists get their own folder**はプレイリストやアルバムをその名前のフォルダに保存し、**Number files in playlist order**は`01 - Title`のように各ファイルの先頭に順番を付けます。どちらもデフォルトでオンです。

## DownloadとAdd to queue

**Download**は上の選択内容でファイルを開始します。**Add to queue**は一時停止状態で追加し、Transfersの**Not started**の下で、**Start all**またはその項目の**Start**をタップするまで待ちます。**Photo**と**All**には**Download**だけが表示されます：バッチはプレイリストのキューを通して1つずつ保存されます。ボタンの上にある**You'll get**は、画質、音声、字幕、サイズをまとめて表示します。

## デフォルト値の由来

この画面はSettings → Video sitesの**Save as**、**Video quality**、**Sound language**、**Audio quality**、**Audio format**、**MP3 bitrate**、埋め込みスイッチから始まります。字幕の言語はSettings → Subtitlesから始まります。ここでの変更はこのダウンロードにだけ適用され、設定側の値は次のリンクのためにそのまま残ります。
