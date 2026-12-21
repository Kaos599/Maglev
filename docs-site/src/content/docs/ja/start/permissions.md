---
title: "権限と初回起動の手順"
description: "Android で Maglev を初めて起動したときの権限画面について、許可またはスキップした場合の動作と、あとから変更する場所を説明します。"
sidebar:
  order: 2
---

Maglev を初めて開くと、通知、ダウンロードフォルダ、バックグラウンド実行、モバイルデータに関する短い画面がいくつか表示されます。それぞれを許可してもスキップしてもかまいません。選択はあとから変更できます。

## ステップの順番

1. **Welcome。** **Get started** で次のステップに進みます。**Skip setup** はセットアップをすぐ終了し、デフォルト設定のままにします。

2. **Notifications** (Android 13 以降のみ)。Maglev は、ダウンロードの完了や進捗を通知するために許可を求めます。**Allow** をタップすると Android の通知許可ダイアログが開きます。**Not now** を選ぶと許可せずに次へ進みます。Android 12 以前では、通知の権限を求める仕組みがないため、このステップは表示されません。

3. **Download folder。** 完了したファイルの保存先 (デフォルトは `Download/Maglev`) が表示されます。**Use this folder** でそのまま使用します。**Choose another…** で Android のフォルダ選択画面が開きます。**Skip** は現在のフォルダを維持します。Android 10 以前では、公開フォルダへの保存に権限が必要なため、**Use this folder** をタップするとストレージへのアクセスも求められます。拒否すると警告が表示され、このステップは開いたままになります。選んだフォルダに直接書き込めない場合、Maglev はファイルの完了時に 1 つずつそのフォルダへコピーします (画面にもその旨が表示されます)。

4. **Keep running。** Android はバッテリー節約のためにダウンロードを停止することがあります。**Allow** をタップすると、Maglev を対象外にする設定を求める Android のバッテリー設定が開き、バックグラウンドでもダウンロードを続けられます。**Skip** は設定を変更しません。

5. **Mobile data。** **Wi-Fi only** または **Wi-Fi and mobile data** を選び、**Continue** をタップします。最初は **Wi-Fi and mobile data** が選ばれています。**Wi-Fi only** にすると、Wi-Fi に接続するまでダウンロードは待機します。**Continue** で選択を保存し、セットアップを終了します。

## 画面のイメージ

<div class="maglev-shots">
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-01-welcome.webp" alt="初回起動: 「ほとんどどんなリンクでもダウンロード」、Get started と Skip setup のボタン。" width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-02-notifications.webp" alt="通知のステップ: 「完了したらお知らせ」、Allow と Not now。" width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-03-folder.webp" alt="ダウンロードフォルダのステップ: Download/Maglev、Use this folder、Choose another…、Skip。" width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-04-background.webp" alt="バックグラウンド実行のステップ: Keep running、Allow と Skip。" width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-05-mobile-data.webp" alt="モバイルデータのステップ: Wi-Fi only または Wi-Fi and mobile data、Continue。" width="540" height="1200" loading="lazy" />
  </figure>
</div>

## Not now や Skip を選んだ場合

- 通知: Maglev はダウンロードの進捗や完了通知を表示できず、Android のダウンロードサービス通知も表示されません。アプリを開いている間はダウンロードは続行しますが、バックグラウンドでは Android によって停止されやすくなります。
- ダウンロードフォルダ: 画面に表示されているフォルダがそのまま使われます。
- Keep running: 何も変わらず、端末がアイドル状態のときに Android がダウンロードを停止することがあります。
- Welcome で **Skip setup**: モバイルデータでのダウンロードを含め、すべてデフォルト設定が適用されます。

## あとから選択を変更する

- 通知: Android の設定 → アプリ → Maglev → 通知。
- バッテリー: Android の設定 → アプリ → Maglev → バッテリー を開き、制限なしのバックグラウンド使用を許可します。正確な項目名は Android のバージョンによって異なります。
- ダウンロードフォルダ: Maglev の Settings → Storage。
- モバイルデータ: Maglev の Settings → Network → Wi-Fi only。
- Android 10 以前のストレージアクセス: Android の設定 → アプリ → Maglev → 権限 → ストレージ。
