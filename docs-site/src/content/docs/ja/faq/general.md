---
title: "Android 版 Maglev のよくある質問"
description: "Maglev の料金、安全性、広告、オープンソースコード、対応 Android バージョン、iPhone 版の有無、アップデート、新しいスマホへの移行についての回答をまとめています。"
sidebar:
  order: 1
---

## Maglev は無料ですか？広告やトラッキングはありますか？

Maglev は GPL-3.0 の下で無料かつオープンソースです。広告も解析もなく、アカウントも必要ありません。

## Maglev の iPhone 版はありますか？

Maglev は Android 7.0 以降で動作する、スマホ、タブレット、Chromebook、エミュレーター向けの Android アプリです。公式の Maglev は Android アプリだけです。

## Maglev はどの Android バージョンに対応していますか？

Maglev は Android 7.0 以降で動作します。

## どの APK ファイルをダウンロードすべきですか？

ほとんどの最新スマホは `arm64-v8a` です。古い 32 ビット端末は `armeabi-v7a`、Chromebook とエミュレーターは `x86_64`、`universal` はどの Android 端末でも動作します。[Maglev をインストール](/maglev/docs/start/install) をご覧ください。

## Maglev は安全にインストールできますか？

Maglev は GitHub でオープンソースとして公開されており、公式の APK はすべて同じ証明書で署名されているため、[Maglev をインストール](/maglev/docs/start/install) で SHA-256 フィンガープリントと `SHA256SUMS` を確認できます。

## Maglev の設定を新しいスマホに移せますか？

Maglev には **Settings → Backup and restore** があり、設定をエクスポートして新しいスマホに移せます。API キーはバックアップに含まれません。

## Maglev は他のダウンローダーとどう違いますか？

[harshdayal.dev/maglev/compare](https://harshdayal.dev/maglev/compare) で、Maglev と他の Android ダウンローダーを比較できます。

## Maglev を支援するには？

GitHub でプロジェクトにスターを付ける、明確なバグを報告する、または [harshdayal.dev/maglev/sponsor](https://harshdayal.dev/maglev/sponsor) を訪ねる方法があります。
