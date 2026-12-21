# Android に Maglev をインストールする

_Android 7.0 以降に Maglev を 1 分以内でインストールできます。スマホのアーキテクチャに合った APK の選び方、署名キーの確認、最新版の維持について説明します。_

**要点:** Maglev-v1.7-universal.apk をダウンロードし (Android 7.0 以上の端末ならどれでも動作します)、開いて **Install** をタップします。無料でオープンソース、アカウントは不要です。

## 4 ステップでインストール

1. [Maglev のダウンロードページ](https://harshdayal.dev/maglev#install) または [GitHub の最新リリース](https://github.com/Kaos599/Maglev/releases/latest) を開きます。
2. お使いのスマホに合う推奨 APK をダウンロードします (ほとんどのスマホは `arm64-v8a` です。わからない場合は `universal` を選んでください)。
3. ダウンロードしたファイルを開き、**Install** をタップします。Android から求められたら、その提供元 (ブラウザやファイルマネージャー) にアプリのインストールを許可します。
4. **Maglev** を開き、初回起動の画面に沿って通知を許可し、ダウンロードフォルダを選びます。

## 信頼できるのは公式の入手元だけ

Maglev は [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) または [harshdayal.dev/maglev](https://harshdayal.dev/maglev) からのみインストールしてください。

Maglev は Android 7.0 以降で動作する、スマホ、タブレット、Chromebook、エミュレーター向けの Android アプリです。公式の Maglev は Android アプリだけです。

## アップデート

Maglev 内で **Settings → Updates → Check for updates** を開くと、新しいリリースをインストールできます。動画サポート (yt-dlp) は Wi-Fi 接続時に **Settings → Video sites** から個別に更新されます。

## 詳細オプション

  ### どの APK ファイルを選べばいいですか？ (ダウンロードサイズを小さくしたい場合)

GitHub の各リリースには 4 つのファイルが含まれています。現在のバージョン: **1.7**。

        ファイル
        選ぶ目安

      - `Maglev-v1.7-arm64-v8a.apk`: Most phones from the last six years
- `Maglev-v1.7-armeabi-v7a.apk`: Older 32-bit phones
- `Maglev-v1.7-x86_64.apk`: Chromebooks and emulators
- `Maglev-v1.7-universal.apk`: Any device, if you are not sure

  ### Obtainium で自動更新する

Obtainium を使っている場合は、このリポジトリの URL を追加するとリリースを自動で追跡できます:

  ```
https://github.com/Kaos599/Maglev
```

  ### ファイルが本物か確認する (SHA-256 フィンガープリント)

公式の Maglev APK はすべて同じ証明書で署名されています。SHA-256 フィンガープリントは次のとおりです:

  ```
c8e15bd47fb39fb2248d8b501a677e61be564d52ba535e31a1608564e35df3c4
```

GitHub のリリースページにある SHA256SUMS とファイルのハッシュを比較することも、apksigner verify --print-certs &lt;file.apk&gt; を実行することもできます。
