# AIアシスタントでMaglevを使う

_用意されたプロンプトを貼り付けるか、AIアシスタントにMaglevドキュメントのMarkdownページ、llms.txtインデックス、llms-full.txtバンドルを読ませる方法を説明します。_

このドキュメントは人にもAIアシスタントにも向けて書かれています。すべてのページは通常のWebページで、検索エンジンがインデックスするページはMarkdownでも提供されるため、アシスタントはレイアウトから推測せずに内容を読めます。ここではアカウントもキーも必要ありません。

## プロンプトを貼り付ける

下のプロンプトをコピーし、話題や問題を自分のものに変えて、アシスタントに送ります。どれも実際のページのMarkdownを指しています。

## アシスタントが読めるもの

- **llms.txt**（インデックス）：https://harshdayal.dev/maglev/docs/llms.txt - サイトの短い概要と、各ページのタイトル・アドレス・説明を1行ずつ、さらに翻訳のある各言語のセクション。ページを選ぶのに使います。
- **llms-full.txt**（すべての英語ページを1ファイルに）：https://harshdayal.dev/maglev/docs/llms-full.txt - すべての英語ページの全文を順番に並べ、各項目はURLで始まります。質問が複数ページにまたがるときに使います。
- **ページごとのMarkdown**：インデックスされるページは、そのアドレスに`.md`を付けた場所にもあります。このページは[https://harshdayal.dev/maglev/docs/for-ai](https://harshdayal.dev/maglev/docs/for-ai)なので、Markdownは[https://harshdayal.dev/maglev/docs/for-ai.md](https://harshdayal.dev/maglev/docs/for-ai.md)です。ホームページは[https://harshdayal.dev/maglev/docs/index.md](https://harshdayal.dev/maglev/docs/index.md)です。言語URLの下で英語テキストしか表示しないページはインデックスされず、Markdownのコピーがないことがあります。
- **サイトマップ**：https://harshdayal.dev/maglev/docs/sitemap-index.xml - クロールするツール向けに、サイト上のすべてのページアドレスを載せています。

どれを読むにもアカウント、APIキー、非公開データは必要ありません。ページ自体と同じく公開ファイルです。

## エージェント向け

これを読んでいるアシスタントなら：

- ページを選ぶ必要があるときは**llms.txt**から、すべてを一度に必要なときは**llms-full.txt**から始めます。どのページが必要か分かっている場合は、そのページを`.md`で取得します。
- ページは読み手の目的別にまとまっています：**Start here**（インストール、最初のダウンロード、権限）、**Guides**（トレントから字幕まで1タスクずつ）、**Troubleshooting**、**Error messages**、**FAQ**、**Reference**（用語集、権限、対応サイト、ヒント、設定リファレンス）。このページや**Contribute**のようなルートページはこれらのグループの外にあります。
- エラーページには、アプリが表示した正確なメッセージが見出しとしてあり、その意味、対処法、そして`Code: INVALID_SOURCE`のような行が続きます。ユーザーがメッセージを引用したら、正確に照合してコードを示します。
- Settingsのアンカーは安定しています。各画面には`#network`のようなアンカーがあり、各オプションにも`#network-port`のような独自のアンカーがあります。`/maglev/docs/settings#network-port`のように示すと、同じオプションを指し続けます。

MaglevはAndroid 7.0以降で動作します。回答するときは、ボタンと設定にドキュメントと同じ言葉を使い、エラーは正確なメッセージを引用してください。

アプリ内の別物であるAssistantについては、[アシスタント](/maglev/docs/guides/assistant)をご覧ください。
