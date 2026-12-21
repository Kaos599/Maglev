# AndroidにMaglevをインストールする

_Android 7.0以降にMaglevを1分以内でインストールできます。スマホのアーキテクチャに合ったAPKの選び方、署名キーの確認、最新版の維持について説明します。_

**要点：** Maglev-v1.7-universal.apkをダウンロードし（Android 7.0以上の端末ならどれでも動作します）、開いて**Install**をタップします。無料でオープンソース、アカウントは不要です。

## 4ステップでインストール

1. [Maglevのダウンロードページ](https://harshdayal.dev/maglev#install)または[GitHubの最新リリース](https://github.com/Kaos599/Maglev/releases/latest)を開きます。
2. お使いのスマホに合う推奨APKをダウンロードします（ほとんどのスマホは`arm64-v8a`です。わからない場合は`universal`を選んでください）。
3. ダウンロードしたファイルを開き、**Install**をタップします。Androidから求められたら、その提供元（ブラウザやファイルマネージャー）にアプリのインストールを許可します。
4. **Maglev**を開き、初回起動の画面に沿って通知を許可し、ダウンロードフォルダを選びます。

## 信頼できるのは公式の入手元だけ

Maglevは[github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev)または[harshdayal.dev/maglev](https://harshdayal.dev/maglev)からのみインストールしてください。

MaglevはAndroid 7.0以降で動作する、スマホ、タブレット、Chromebook、エミュレーター向けのAndroidアプリです。公式のMaglevはAndroidアプリだけです。

## アップデート

Maglev内で**Settings → Updates → Check for updates**を開くと、新しいリリースをインストールできます。動画サポート（yt-dlp）はWi-Fi接続時に**Settings → Video sites**から個別に更新されます。

## 詳細オプション

  ### どのAPKファイルを選べばいいですか？（ダウンロードサイズを小さくしたい場合）

GitHubの各リリースには4つのファイルが含まれています。現在のバージョン：**1.7**。

        ファイル
        選ぶ目安

      - `Maglev-v1.7-arm64-v8a.apk`: Most phones from the last six years
- `Maglev-v1.7-armeabi-v7a.apk`: Older 32-bit phones
- `Maglev-v1.7-x86_64.apk`: Chromebooks and emulators
- `Maglev-v1.7-universal.apk`: Any device, if you are not sure

  ### Obtainiumで自動更新する

Obtainiumを使っている場合は、このリポジトリのURLを追加するとリリースを自動で追跡できます：

  ```
https://github.com/Kaos599/Maglev
```

  ### ファイルが本物か確認する（SHA-256フィンガープリント）

公式のMaglev APKはすべて同じ証明書で署名されています。SHA-256フィンガープリントは次のとおりです：

  ```
c8e15bd47fb39fb2248d8b501a677e61be564d52ba535e31a1608564e35df3c4
```

GitHubのリリースページにあるSHA256SUMSとファイルのハッシュを比較することも、apksigner verify --print-certs &lt;file.apk&gt;を実行することもできます。
