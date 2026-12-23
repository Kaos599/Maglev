---
title: "トレントソースを検索する"
description: "Maglevで有効にしたトレントソースを検索し、サイズやシーダー数で並べ替え・絞り込み、自分のJackettまたはProwlarrサーバーも接続する方法を説明します。"
sidebar:
  order: 12
---

<div class="maglev-tldr">
  <strong>要点：</strong><strong>Search</strong>タブにタイトルを入力します。Maglevがオンにしたすべてのソースに問い合わせ、結果をまとめます。
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/search-01-empty.webp" alt="Searchタブ：名前の入力欄、All・Movies・TV・Anime・Musicのチップ、Search 6 sources at onceとAdd sources。" width="540" height="1200" loading="lazy" />
</figure>

**Search**タブは、**Settings → Search sources**で有効にしたトレントソースを検索します。

## 検索と絞り込み

タイトルを入力して検索します。結果の上には、見つかった件数とソースに関する1行が表示されます。

- **Best match**（デフォルト）は、入力したすべての単語を含む結果を先に、次に共有者の多い順に並べます。
- **Most shared**はシーダー数で並べます。
- サイズのスライダーは小さすぎる結果や大きすぎる結果を隠し、**Custom size**では1.5 GBから4 GBのような正確な範囲を指定できます。
- **Hide torrents no one is sharing**はシーダーが0の結果を除きます。
- **Reset**はデフォルトの並び順に戻します。

結果をタップするとファイル一覧付きの**Add torrent**が開き、メニューからは追加せずにマグネットをコピーまたは共有できます。

## ソース

- **Show adult sources**はオンにするまで18歳以上のソースを隠します。オンにすると結果は**Adult**チップに表示され、**Include adult results in All**で通常の結果に混ぜられます。
- **Warn about risky sources**は、悪質なアップロードで知られるソースの結果に印を付けます。
- 繰り返し失敗するソースは数分間休み、検索を遅くし続けません。
- **Clear robot-check passes**は、サイトが記憶した「ロボットではありません」の確認を忘れさせます。
- Project Gutenbergの無料書籍やLibriVoxのオーディオブックもソースです。トレントではなく通常のファイルダウンロードとして開きます。

## JackettとProwlarr

自分のインデクサーを動かしている場合は、**Settings → Search sources**でそのTorznabアドレスを追加します。結果は公開ソースの隣に表示されます。

## ソースは自動で更新される

ソースリストは署名付きで、アプリの更新なしに更新されます。**Settings → Updates → Search sources and trackers**で最終確認時刻を確認するか、タップして今すぐ確認します。

## 結果が出ないのはなぜ？

検索が空になるほとんどは、ソース、フィルター、検索語の問題です：オフのソースや応答しなかったソースは何も返せず、サイズ、シーダー数、ソースのフィルターが届いた結果を隠すこともあります。件数の下のソース行を読み、フィルターを緩めるかソースを増やしてください。

- 単語を少なく、短くしてみる。
- もっとソースをオンにする。
- ソース行を確認する：応答しなかったサイトは理由とともに表示されます。タップすると、どのソースがなぜ失敗したか（接続なし、時間内に応答なし、ボットチェック、簡単な確認が必要）が分かります。
- 遅いサイトがタイムアウトし続ける場合は、**Settings → Search sources**の**Wait for slow sources**を増やします。
- 成人向けの結果には**Show adult sources**をオンにしたうえで**Adult**チップか**Include adult results in All**が必要です。
- サイズ範囲とソースフィルターを解除し、**Sort and filter**で**Hide torrents no one is sharing**をオフにします。
- **Trusted uploaders only**はThe Pirate Bayの通常のアップロードを隠します。表示するには**Settings → Search sources**でオフにしてください。
- カテゴリのチップ（Movies、TV、Anime、Music）を扱うソースがない場合は**All**を選びます。
