---
title: "動画と音声のダウンロードに関するよくある質問"
description: "対応している動画・音楽サイト、リンクが使えない場合、ライブ配信、保護された動画、限定公開リンクのサインイン、音声形式についての回答をまとめています。"
sidebar:
  order: 2
---

## Maglev はどの動画サイトに対応していますか？

Maglev は動画サポート (yt-dlp) で動画を読み取ります。yt-dlp は 1,000 以上の公開動画・音声サイトに対応しています。名前付きリストと、yt-dlp の完全なリストへのリンクは [対応サイト](/maglev/docs/reference/supported-sites) をご覧ください。

## 動画サイトが使えなくなったのはなぜ？

動画サイトは頻繁にページを変更します。Maglev は Wi-Fi 接続時に動画サポートを自動で更新します。**Settings → Video sites → Check now / Update now** を実行することもできます。

## Maglev はどんな動画を保存できますか？

Maglev は、オンデマンド配信を含む公開動画と音声を保存できます。ライブ配信と DRM 保護された動画はサイトのプレーヤーで再生され、Maglev はその保護を尊重します。

## Instagram などのサイトでサインインを求められるのはなぜ？

一部のサイトでは、特定の投稿やストーリーを見るのにアカウントが必要です。**Settings → Video sites → Sites that use your account** でサインインできます。プライベートタブはアカウントの Cookie を送信しません。

## Maglev はどの音声形式を保存できますか？

動画や音楽のリンクを追加するときに **Audio only** に切り替えます。Maglev は元の音声トラックをそのまま保存するか、Opus、M4A、MP3 に変換できます。

## SoundCloud や YouTube Music から曲をダウンロードするには？

SoundCloud、YouTube Music、JioSaavn は名前付きの音楽サイトなので、リンクは Audio で開きます。音質と形式を選び、Download をタップします。Bandcamp と Audiomack も同じように動作し、アルバム、セット、プレイリストは **Choose videos** が開き、欲しい曲にチェックを入れます。

形式は **Best quality**、**Original**、**Opus**、**M4A**、**MP3** で、ページが提供しているものから選べます。MP3 は最後にスマホがエンコードするため少し時間がかかります。

## 動画と音声のダウンロードはどこに保存されますか？

他のダウンロードと同じく `Download/Maglev` に保存され、**Sort by type** がオン (デフォルト) の場合は、動画は **Videos**、曲は **Music** に入ります。ダウンロードごとに選んだフォルダはそのまま使われ、完了した項目のページには **Open folder** でフォルダが表示されます。

**Settings → Storage** でデフォルトのフォルダと種類別フォルダの名前を変更できます。Maglev がフォルダへのアクセスを失った場合は、Storage ページにその旨が表示され、フォルダを選び直すまでアプリ内ストレージに保存されます。

## 動画のダウンロードが失敗したのはなぜ？

失敗の多くはサイト側が原因です。ページが変わった、アカウントが必要、ストリームの断片しか送ってこない、動画がロックされている、などです。Maglev のメッセージには理由と、役立つ可能性のある操作 (Try again、Update now、Open in browser など) が示されます。

- **The site changed:** **Settings → Video sites** を開き、**Check now** または **Update now** をタップします。Wi-Fi 接続時には自動でも更新されます。
- **The video is live or protected:** Maglev は保存できません。保護された動画はサイト独自のプレーヤーで再生されます。
- **Maglev can't save the stream:** Maglev のブラウザでページを開き、動画を再生して **Find videos** から保存します。
- **The site needs an account:** 下のサインインの質問をご覧ください。
- **No space or no folder access:** 空き容量を確保するか、**Settings → Storage** でダウンロードフォルダを選び直してください。
- **The link is private, removed or blocked where you are:** 動画の別のコピーを試してください。

各メッセージの説明は [動画サイトのエラーメッセージ](/maglev/docs/errors/video-sites) にあります。

## 動画でサインインを求められるのはなぜ？

一部のサイトは、サインインしている人にしか動画、ストーリー、投稿を表示しません。**Settings → Video sites → Sites that use your account** にサイトを追加し、Maglev のブラウザでサインインします。プライベートタブはアカウントの Cookie を送信せず、非公開または会員限定の動画はアカウントを拒否する場合もあります。
