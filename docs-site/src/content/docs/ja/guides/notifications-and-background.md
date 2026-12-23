---
title: "通知とバックグラウンド実行"
description: "画面をオフにしてもダウンロードを続ける方法、通知の見た目の選び方、通知とクイック設定タイルからの操作方法を、順を追って説明します。"
sidebar:
  order: 20
---

Maglevは、進行中の通知を出すフォアグラウンドサービスでダウンロードを実行します。アプリを離れたり画面をオフにしたりしても処理を続けるには、Androidはこの通知を必要とします。

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/notifications-and-background-01.webp" alt="通知の設定：Pause allとStop Maglev付きの概要通知のプレビュー、One summaryとOne per downloadの選択、大きなダウンロード用のOwn notification、Finished-download alerts、Live progress in status bar。" width="540" height="1200" loading="lazy" />
</figure>
## 通知の見た目を選ぶ

**Settings → Notifications**を開きます：

- **How downloads look in notifications**：**One summary**はすべてを1つの通知にまとめ、プログレスバーも1つにします。**One per download**はダウンロードごとに、PauseとCancel付きのバーを最大5つ表示します。
- **Own notification for big downloads**：One summaryを使っているとき、1 GBを超えるダウンロードに独自の通知を出します。
- **Finished-download alerts**：完了音とバナー用のAndroidの通知設定を開きます。
- **Live progress in status bar**（Android 16以降）：AndroidのLive Updates設定を開きます。

画面のプレビューで、各選択がどのように表示されるか確認できます。

## 通知の操作

進行中の通知には最大3つの操作があります：

- **Pause all**は実行中の転送をすべて保留します。
- **Resume all**はPause allで止めた転送を再開します。自分で一時停止したダウンロードは一時停止のままです。
- **Stop Boost mode**はBoostの実行中に表示されます。
- **Stop Maglev**は、アプリを再び開くまでバックグラウンド処理を停止します。

クイック設定のタイルも1回のタップで同じ操作ができます：何か実行中ならすべて一時停止、一時停止中ならすべて再開、何も実行していなければMaglevを開きます。

## ダウンロードを続ける

画面をオフにするとダウンロードが止まる場合は：

1. Maglevに通知を許可します。通知がないと、Androidがバックグラウンド処理をより早く止めることがあります。
2. Androidの**Settings → Apps → Maglev → Battery**を開き、**Unrestricted**に設定します。
3. スマホメーカー独自のアプリ終了機能がある場合は、[dontkillmyapp.com](https://dontkillmyapp.com)で確認してください。
4. 一時停止ルール（Wi-Fi only、VPN only、バッテリー、スケジュール）が転送を保留していないか確認します。

最近使ったアプリからMaglevをスワイプして消しても、実行中のダウンロードは止まりません。止めるのは**Stop Maglev**です。詳しいチェックリストは[バックグラウンドでダウンロードが止まる](/maglev/docs/troubleshooting/background)をご覧ください。

## 再起動後

**Settings → Adding and finishing**の**Resume after restart**は、スマホの再起動後にMaglevがダウンロードを再開するかを決めます。**Close when done**では、すべて完了したときにMaglevが自分で終了します。
