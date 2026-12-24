---
title: "ドキュメントに貢献する"
description: "Maglev Docsの誤りを報告し、MarkdownやMDXページを編集し、ジェネレーターと文体チェックを実行し、ドキュメントサイトをローカルでビルドする方法を説明します。"
sidebar:
  order: 2
---

Maglevのドキュメントは[Maglevリポジトリ](https://github.com/Kaos599/Maglev)の`docs-site/`にあります。MarkdownとMDXで書かれ、AstroとStarlightで構築され、[harshdayal.dev/maglev/docs](https://harshdayal.dev/maglev/docs)で公開されています。

## 誤りを報告する

[GitHub](https://github.com/Kaos599/Maglev/issues)で、ページのアドレス、間違っている文、期待する内容を添えてissueを開きます。スクリーンショットがあると助かります。修正方法が分かっている場合は、そのままプルリクエストを送ってもかまいません。

## ページを編集する

すべてのページに、GitHubで開く**Edit page**リンクがあります。そこでファイルを編集し、`dev`向けにプルリクエストを開きます。変更は1ページ・1理由にまとめるとレビューしやすくなります。

## 生成されたページは編集しない

一部のページは生成されており、先頭に書き出すスクリプトを示すコメントがあります。その編集は次の`npm run gen`で上書きされます。代わりにソースを編集してください：

- Settingsの説明、デフォルト、ヒントは`docs-site/data/settings-notes.yaml`
- エラーメッセージと対処法は`docs-site/data/error-notes.yaml`
- 対応サイトの補足は`docs-site/data/sites-extra.yaml`

ほかの生成ページもアプリに従います：設定、エラーコード、対応ホスト、ヒント、リリースノート。アプリが変わったら`npm run gen`を実行し、結果をコミットしてください。

## 文章の声とスタイル

1人の読者に向けて、現在形で、平易で落ち着いた英語を書きます。ボタンや設定は画面に表示されるとおりの名前を**太字**で書きます。文は短く、1文に1つの考えを入れます。何が起きたか、次に何をするかを伝えます。感嘆符、マーケティング用語、埋め草、エンジン内部や生のハッシュのような専門用語はユーザーページに書きません。法的な表現は中立に保ちます：Maglevは何もホストしておらず、ダウンロードが合法かどうかはコンテンツとあなたの国によります。

## ローカルでビルドして確認する

Node 22.23.4以降が必要です。リポジトリのルートで：

```bash
cd docs-site
npm ci
npm run gen
npm run lint:voice
npm run build
```

- `npm ci`は固定された依存関係をインストールします。
- `npm run gen`は生成ページを作り直します。メモファイルを変更したあとに再実行してください。
- `npm run lint:voice`は手書きページに禁止語やスタイル違反がないか確認します。
- `npm run build`は生成ページが最新かを確認し、文体チェックを実行し、サイトとリンクをビルドします。

`npm run dev`は執筆中にサイトを配信し、`npm run preview`はビルド済みのコピーを配信します。文章だけを変更した場合は`npm run lint:voice`が手早い確認方法です。

## アプリに貢献する

Maglev本体のコード変更については、[CONTRIBUTING.md](https://github.com/Kaos599/Maglev/blob/dev/CONTRIBUTING.md)と、[handbook/README.md](https://github.com/Kaos599/Maglev/blob/dev/handbook/README.md)から始まる公開ハンドブックをお読みください。アーキテクチャ、テスト、状態機械、マージしやすいプルリクエストの作り方を扱っています。
