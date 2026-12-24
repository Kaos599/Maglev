---
title: "Maglevが使うAndroidの権限"
description: "Maglevが宣言するすべてのAndroid権限、それぞれを必要とする機能、あとからオフにする方法、そしてMaglevが決して要求しない機微な権限について説明します。"
sidebar:
  order: 4
---

Maglevはダウンローダーに必要な権限だけを要求します。ほとんどは通常の権限で、Androidがインストール時に確認なしで付与します。確認が表示されるのは、通知（Android 13以降）、ストレージ（Android 10以前）、そして初回起動中に**Allow**をタップしたときのバッテリー最適化の除外だけです。

## Maglevが宣言する権限

| 権限 | Maglevが使う理由 |
| --- | --- |
| `INTERNET` | ファイルとトレントをダウンロードし、動画ページを開き、新しいバージョンを確認します。 |
| `ACCESS_NETWORK_STATE` | オンラインかどうか、接続がWi-Fiかモバイルデータかを読み取り、Wi-Fi onlyなどのネットワークルールを適用できるようにします。 |
| `CHANGE_NETWORK_STATE` | Boostがモバイルデータ接続を要求できるようにし、ダウンロードがWi-Fiも使っているときに両方を同時に動かせるようにします。 |
| `ACCESS_WIFI_STATE` | Wi-Fiに接続しているかを読み取り、Wi-Fi onlyを適用し、ダウンロード中はWi-Fiロックを保持します。ネットワークの名前は読み取りません。 |
| `WAKE_LOCK` | ダウンロード中にプロセッサとWi-Fiを起動状態に保ち、画面がオフになっても中断されないようにします。 |
| `FOREGROUND_SERVICE` | 通知付きのフォアグラウンドサービスでダウンロードを実行し、アプリを離れてもAndroidが停止しないようにします。 |
| `FOREGROUND_SERVICE_DATA_SYNC` | バックグラウンドでデータを移動するためのサービスタイプを宣言します。 |
| `FOREGROUND_SERVICE_SPECIAL_USE` | Android 14以降で、6時間の制限がないピアツーピア転送のサービスタイプを宣言します。 |
| `POST_NOTIFICATIONS` | ダウンロードの進捗、完了通知、サービスの通知を表示します。Android 13以降では、表示する前にAndroidが許可を求めます。 |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | 初回起動時にバッテリー設定画面を開き、Maglevを動かし続けられるようにします。確認ダイアログはAndroidが表示します。 |
| `WRITE_EXTERNAL_STORAGE` | Android 10以前で、完了したファイルをDownload/Maglevに保存します。これらのバージョンに限られるため、新しいAndroidでは要求されません。 |

エンジンモジュールも2つの通常権限を宣言しています：再起動やアプリの更新後に未完了のダウンロードを再開するための`RECEIVE_BOOT_COMPLETED`と、Android 16以降でダウンロード通知をLive Updateとして表示するための`POST_PROMOTED_NOTIFICATIONS`です。

## アップデータの権限

アプリ内アップデータは、これらの権限をマニフェストに追加します。ストア向けのビルドでは、ストアが更新をインストールするため、アップデータとこれらの権限は削除されます。

| 権限 | アップデータが使う理由 |
| --- | --- |
| `REQUEST_INSTALL_PACKAGES` | ダウンロードしたMaglevのAPKをAndroidのインストーラーに渡します。 |
| `UPDATE_PACKAGES_WITHOUT_USER_ACTION` | Android 12以降で、同じインストーラーからの更新が確認画面をスキップできるようにします。 |
| `ENFORCE_UPDATE_OWNERSHIP` | Android 14以降で、アップデータが更新の所有権を主張できるようにし、Androidが受け入れるようにします。 |

## Maglevが要求しない権限

Maglevは位置情報を決して要求しません。連絡先、カメラ、マイク、電話、SMS、オーバーレイの権限も要求しません。オーバーレイ（`SYSTEM_ALERT_WINDOW`）、生体認証（`USE_BIOMETRIC`）、指紋（`USE_FINGERPRINT`）の権限は明示的にブロックされているため、ライブラリが要求してもアプリには入りません。Maglevはこれらのどれも使用しません。
