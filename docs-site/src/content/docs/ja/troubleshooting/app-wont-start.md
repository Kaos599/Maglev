---
title: "ダウンローダーが起動しない"
description: "Android版Maglevで「ダウンローダーが起動しませんでした」と表示されたエラーを、空き容量不足、問題のあるアップデート、権限、公式APKの順に確認して解決します。"
sidebar:
  order: 4
---

Maglevは、内蔵のダウンローダーを読み込めないか起動できないときに**The downloader didn't start**を表示します。このときMaglevが偽のダウンロード進捗を表示することはありません。

## 試すこと

1. 画面の**Start the downloader**（または**Retry**）をタップします。
2. エラーにストレージや権限のことが書かれている場合は、**Pick folder again**をタップして`Download/Maglev`または書き込み可能な別のフォルダを選びます。
3. スマホを再起動して、もう一度Maglevを開きます。
4. [GitHub Releases](https://github.com/Kaos599/Maglev/releases/latest)から、スマホに合った最新のAPKを再インストールします（ほとんどのスマホは`arm64-v8a`、古い32ビット端末は`armeabi-v7a`、または`universal`）。

それでも失敗する場合は、**Copy details**が表示されていればタップして、[バグの報告](/maglev/docs/troubleshooting/report-a-bug)に従ってください。
