---
title: "Maglevと動画サポートの更新"
description: "Maglev Androidアプリを更新し、yt-dlpの動画サポートやフィルター・検索元のリストを最新にし、署名済みリリースの確認と自動更新チェックの設定を行う方法を説明します。"
sidebar:
  order: 25
---

<div class="maglev-tldr">
  <strong>要点：</strong><strong>Settings → Updates</strong>にアプリの更新、動画サポート、リストがあります。今すぐ確認するか、1日1回のMaglevの確認に任せられます。
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/updates-01-app.webp" alt="更新の設定：アプリのバージョン1.7、Check for updates（最新）、Download on Wi-Fiが選択された3つの更新モード、自動チェックのスイッチ。" width="540" height="1200" loading="lazy" />
</figure>

Maglevは3つの異なる方法で更新されます。それぞれが**Settings → Updates**に独自の行を持っています。

## アプリ

- **App version**は現在実行しているバージョンを表示します。
- **Check for updates**は新しいリリースを今すぐ探します。
- **When an update is found**は、更新が見つかった後の動作を選びます：**Tell me**、**Download on Wi-Fi, then ask**、**Install automatically**。
- **Check automatically**をオンにすると、Maglevは閉じている間も1日1回確認します。
- **Check for updates another way**は、署名された更新情報を確認できない場合にGitHubを直接使います。Maglevはインストール前にファイルを確認し、インストールはあなたが確認します。
- **Show new features after updates**は、短い「新機能」ウィンドウの表示をオンまたはオフにします。

更新は署名され、検証されています。AndroidがMaglevからのアプリのインストールを許可するよう求めたら、この提供元に対して許可してください。Maglevは自分がダウンロードして確認したものだけをインストールします。

Maglevは[github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev)または[harshdayal.dev/maglev](https://harshdayal.dev/maglev)からのみインストールしてください。他の人がビルドしたコピーは自己更新できず、Updatesページにもその旨がGitHubへのリンクとともに表示されます。

## 動画サポート

動画サイトは頻繁にページを変更するため、Maglevは動画サポート（yt-dlp）を個別に更新します：

1. **Settings → Video sites**を開きます。
2. **Check now**は新しい動画サポートを探し、**Update now**はそれをインストールします。

自動更新はWi-Fiのみを使用します。**Update on mobile data**をオンにするとモバイルデータ通信も使えるようになり、手動のUpdate nowは、あなたが実行したためモバイルデータを使うことがあります。

## リスト

広告ブロックのリスト、検索元、トラッカーはダウンロードされるファイルなので、アプリを更新しなくても更新されます：

- **Update lists automatically**は、毎日のチェックをオンまたはオフにします。
- **Filter lists**は最後に更新された日時を表示します。**Update now**で更新します。
- **Search sources and trackers**はトレント検索について同じことを行います。

ダウンロードできないリストはあとで再試行され、壊れたリストが適用されることはありません。Maglevは最後に正常だったリストを保持します。
