---
title: "権限と初回起動の手順"
description: "AndroidでMaglevを初めて起動したときの権限画面について、許可またはスキップした場合の動作と、あとから変更する場所を説明します。"
sidebar:
  order: 2
---

Maglevを初めて開くと、通知、ダウンロードフォルダ、バックグラウンド実行、モバイルデータに関する短い画面がいくつか表示されます。それぞれを許可してもスキップしてもかまいません。選択はあとから変更できます。

## ステップの順番

1. **Welcome**。**Get started**で次のステップに進みます。**Skip setup**はセットアップをすぐ終了し、デフォルト設定のままにします。

2. **Notifications**（Android 13以降のみ）。Maglevは、ダウンロードの完了や進捗を通知するために許可を求めます。**Allow**をタップするとAndroidの通知許可ダイアログが開きます。**Not now**を選ぶと許可せずに次へ進みます。Android 12以前では、通知の権限を求める仕組みがないため、このステップは表示されません。

3. **Download folder**。完了したファイルの保存先（デフォルトは`Download/Maglev`）が表示されます。**Use this folder**でそのまま使用します。**Choose another…**でAndroidのフォルダ選択画面が開きます。**Skip**は現在のフォルダを維持します。Android 10以前では、公開フォルダへの保存に権限が必要なため、**Use this folder**をタップするとストレージへのアクセスも求められます。拒否すると警告が表示され、このステップは開いたままになります。選んだフォルダに直接書き込めない場合、Maglevはファイルの完了時に1つずつそのフォルダへコピーします（画面にもその旨が表示されます）。

4. **Keep running**。Androidはバッテリー節約のためにダウンロードを停止することがあります。**Allow**をタップすると、Maglevを対象外にする設定を求めるAndroidのバッテリー設定が開き、バックグラウンドでもダウンロードを続けられます。**Skip**は設定を変更しません。

5. **Mobile data**。**Wi-Fi only**または**Wi-Fi and mobile data**を選び、**Continue**をタップします。最初は**Wi-Fi and mobile data**が選ばれています。**Wi-Fi only**にすると、Wi-Fiに接続するまでダウンロードは待機します。**Continue**で選択を保存し、セットアップを終了します。

## 画面のイメージ

<div class="maglev-shots">
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-01-welcome.webp" alt="初回起動：Download almost any link、Get startedとSkip setupのボタン。" width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-02-notifications.webp" alt="通知のステップ：Know when it is done、AllowとNot now。" width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-03-folder.webp" alt="ダウンロードフォルダのステップ：Download/Maglev、Use this folder、Choose another…、Skip。" width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-04-background.webp" alt="バックグラウンド実行のステップ：Keep running、AllowとSkip。" width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-05-mobile-data.webp" alt="モバイルデータのステップ：Wi-Fi onlyまたはWi-Fi and mobile data、Continue。" width="540" height="1200" loading="lazy" />
  </figure>
</div>

## Not nowやSkipを選んだ場合

- 通知：Maglevはダウンロードの進捗や完了通知を表示できず、Androidのダウンロードサービス通知も表示されません。アプリを開いている間はダウンロードは続行しますが、バックグラウンドではAndroidによって停止されやすくなります。
- ダウンロードフォルダ：画面に表示されているフォルダがそのまま使われます。
- Keep running：何も変わらず、端末がアイドル状態のときにAndroidがダウンロードを停止することがあります。
- Welcomeで**Skip setup**：モバイルデータでのダウンロードを含め、すべてデフォルト設定が適用されます。

## あとから選択を変更する

- 通知：Androidの設定→アプリ→Maglev→通知。
- バッテリー：Androidの設定→アプリ→Maglev→バッテリーを開き、制限なしのバックグラウンド使用を許可します。正確な項目名はAndroidのバージョンによって異なります。
- ダウンロードフォルダ：MaglevのSettings → Storage。
- モバイルデータ：MaglevのSettings → Network → Wi-Fi only。
- Android 10以前のストレージアクセス：Androidの設定→アプリ→Maglev→権限→ストレージ。
