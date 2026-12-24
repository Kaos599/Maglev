---
title: "広告ブロックとブラウザのプライバシー"
description: "Maglev内蔵のAndroidブラウザで、広告ブロックのフィルターリスト、ポップアップとリダイレクトのルール、Cookie、サイトデータを管理する方法を説明します。"
sidebar:
  order: 22
---

Maglevのブラウザは、Braveのブロックエンジン（adblock-rust）とuBlock Origin互換の完全なリストで、広告、トラッカー、ポップアップをブロックします。

## フィルターリスト

広告ブロックはデフォルトでオンです。**Settings → Browser → Filter lists**を開くと、何がオンになっているか確認できます：

- EasyList、EasyPrivacy、uBlock Originのフィルター、badware対策、unbreak修正、Maglev修正、HaGeZiのトラッカー／テレメトリリストなどの**Built in**リスト。
- **Malware**、**Multipurpose**、**Annoyances**、**Regions**のグループ。オンにしたリストはその時点でスマホにダウンロードされます。
- 自分で見つけたリストを追加する**Add list address**と、すべてを更新する**Update now**。

リストは**Settings → Updates**で毎日更新され、壊れたリストが適用されることはありません。

## 1つのサイトでブロックをオフにする

**Settings → Browser → Ads and pop-ups → Allowed sites**で、広告を表示させたいサイトを追加します。ほかのサイトではブロックが続きます。ブラウザのメニューにも、ブロックせずに再読み込みする項目があります。

## ポップアップとリダイレクト

- **Ask me**：サイトがポップアップを開く前に、カードで確認します。
- **Always block**：タップせずに何かが開くことはありません。
- **Always allow**：すべてのポップアップが開きます。
- **Sites with their own setting**にはサイトごとの例外が入り、**Block automatic redirects**や、許可したいリダイレクト先を追加する**Add destination**を含みます。
- **Blocked pop-ups**は止められたものを一覧表示します。

## プライバシーとサイトデータ

**Settings → Browser → Privacy and site data**で：

- **Private browsing**はプライベートモードをオンにします。
- **Save history**、**Suggest from history**、**Clear history when Maglev closes**で、何を保存するかを決めます。
- **Keep pop-up and ad choices from private tabs**は、プライベートタブで行った選択をタブを閉じたあとも残すかを決めます。
- **Clear browsing data**はCookie、キャッシュ、履歴を一度に消去します。

プライベートブラウジングはログイン中のアカウントのCookieを決して送らないため、アカウントが必要な動画のダウンロードはそこで拒否されます。通常のタブか**Sites that use your account**を使ってください。

## ブロックがページを壊すことがある

ブロックをオンにしたままページの動作がおかしい場合は、そのサイトだけを許可するか、ブロックせずに再読み込みするか、Filter listsで原因のリストをオフにしてください。デフォルトのリストで壊れるページは報告してください。Maglev修正を追加できます。
