---
title: "Maglevのよくある問題と対処"
description: "Android版Maglevでよくある問題への手早い回答：進まないトレント、見つからないファイル、遅い速度、失敗する動画リンク、一時停止したダウンロード。"
sidebar:
  order: 2
---

## Waitingでダウンロードが止まる

おそらくルールが保留しています。モバイルデータ使用中に**Wi-Fi only**がオンになっていないか、**Only download over a VPN**がオンのときにVPNに接続していないか、バッテリー残量が下限を下回っていないか、スケジュールの時間外でないかを確認してください。**Settings → Network**、**Power**、**Scheduling**を確認します。

## 画面がオフになると止まる

Androidまたはスマホメーカーが、Maglevをバックグラウンドでスリープさせている可能性があります。[バックグラウンドでダウンロードが止まる](/maglev/docs/troubleshooting/background)をご覧ください。

## トレントが始まらない、ピアがいない

マグネットリンクは、ファイル一覧を取得するために少なくとも1つの接続済みピアが必要です。数分待ってから、VPNとネットワークの設定を確認し、他のトレントが動作するか確かめてください。[トレントのエラーメッセージ](/maglev/docs/errors/torrents#metadata-timeout)をご覧ください。

## 動画でログインを求められる

一部のサイトは、公開投稿や非公開投稿をアカウント確認の背後に隠しています。**Settings → Video sites → Sites that use your account**を開き、Maglevのブラウザでログインしてください。プライベートタブはアカウントのCookieを使いません。[動画サイトのエラーメッセージ](/maglev/docs/errors/video-sites#site-needs-login)をご覧ください。

## 間違ったフォルダに保存された、ファイルが見つからない

Maglevはデフォルトで`Download/Maglev`に保存します。ダウンロードフォルダと、**Sort by type**がオンかどうかを**Settings → Storage**で確認してください。[ファイルの保存先](/maglev/docs/guides/storage-and-folders)をご覧ください。

## 古いスマホでアプリが起動時に終了する

Android 7向けの修正は最近のリリースに含まれています。スマホのアーキテクチャに合った最新のリリースAPKをインストールしてください（古い32ビット端末は`armeabi-v7a`、ほとんどの最新スマホは`arm64-v8a`）。[Maglevをインストール](/maglev/docs/start/install)をご覧ください。

## Maglevへの共有が何も起こらない

代わりにリンクをコピーして**Transfers**を開いてみてください。コピーしたリンクが上部のバーに表示されます。特定のアプリが壊れた形式のリンクを共有する場合は、**Settings → About → Report a bug**から報告してください。
