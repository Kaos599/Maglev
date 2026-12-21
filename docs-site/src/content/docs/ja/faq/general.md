---
title: "Android版Maglevのよくある質問"
description: "Maglevの料金、安全性、広告、オープンソースコード、対応Androidバージョン、iPhone版の有無、アップデート、新しいスマホへの移行についての回答をまとめています。"
sidebar:
  order: 1
---

## Maglevは無料ですか？広告やトラッキングはありますか？

MaglevはGPL-3.0の下で無料かつオープンソースです。広告も解析もなく、アカウントも必要ありません。

## MaglevのiPhone版はありますか？

MaglevはAndroid 7.0以降で動作する、スマホ、タブレット、Chromebook、エミュレーター向けのAndroidアプリです。公式のMaglevはAndroidアプリだけです。

## MaglevはどのAndroidバージョンに対応していますか？

MaglevはAndroid 7.0以降で動作します。

## どのAPKファイルをダウンロードすべきですか？

ほとんどの最新スマホは`arm64-v8a`です。古い32ビット端末は`armeabi-v7a`、Chromebookとエミュレーターは`x86_64`、`universal`はどのAndroid端末でも動作します。[Maglevをインストール](/maglev/docs/start/install)をご覧ください。

## Maglevは安全にインストールできますか？

MaglevはGitHubでオープンソースとして公開されており、公式のAPKはすべて同じ証明書で署名されているため、[Maglevをインストール](/maglev/docs/start/install)でSHA-256フィンガープリントと`SHA256SUMS`を確認できます。

## Maglevの設定を新しいスマホに移せますか？

Maglevには**Settings → Backup and restore**があり、設定をエクスポートして新しいスマホに移せます。APIキーはバックアップに含まれません。

## Maglevは他のダウンローダーとどう違いますか？

[harshdayal.dev/maglev/compare](https://harshdayal.dev/maglev/compare)で、Maglevと他のAndroidダウンローダーを比較できます。

## Maglevを支援するには？

GitHubでプロジェクトにスターを付ける、再現手順がはっきりしたバグを報告する、または[harshdayal.dev/maglev/sponsor](https://harshdayal.dev/maglev/sponsor)を訪ねる方法があります。
