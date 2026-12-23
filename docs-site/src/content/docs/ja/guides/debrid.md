---
title: "Maglevで使うDebridサービス"
description: "自分のTorBox、AllDebrid、Real-Debrid、Offcloudアカウントを接続し、ピア共有なしでトレントをMaglev内の直接ダウンロードに変える方法を説明します。"
sidebar:
  order: 16
---

<div class="maglev-tldr">
  <strong>要点：</strong><strong>Settings → Debrid services</strong>でアカウントを接続し、トレントを追加するときに<strong>Debrid</strong>を選びます。
</div>

**Debrid**サービスは自分のサーバー上でトレントをダウンロードし、ファイルを高速な直接リンクで渡してくれます。自分で登録する有料サービスです。MaglevはDebridなしでも同じように動作します。

## サービスを接続する

1. **Settings → Debrid services**を開きます。
2. **Use debrid**をオンにします。
3. **Services**の下でサービスをタップします：**TorBox**、**AllDebrid**、**Real-Debrid**、**Offcloud**。
4. Maglevが表示するコードまたはPINでサービスのWebサイトにサインインするか、APIキーを貼り付けます。

MaglevのDebridサービスはすべて試験的と表示されます。それぞれ、アプリからのアクセスを許可する有料プランが必要で、すべてのアカウントで動作するとは限りません。TorBoxの無料アカウントはTorBoxのWebサイトで使えますが、Maglevで使うにはTorBoxの有料プランが必要です。

## Debridでトレントを追加する

**Use debrid**がオンのとき、Add torrentには**Direct**と**Debrid · \<service\>**の選択肢が表示されます。**Direct**はトレントを共有している人からダウンロードし、**Debrid**はサービスに取得を依頼してからファイルをスマホに保存します。

**Settings → Debrid services → Adding torrents**で：

- **Default for new torrents**はAdd torrentが最初に選ぶ項目です。トレントごとに変更できます。
- **If the service doesn't have it**は、サービスがまだトレントをキャッシュしていない場合の動作を選びます：**Ask**、**Fetch it there**（アカウントの有効なダウンロード枠を1つ使います）、**Download directly**。
- **Remove from the service after download**は、ファイルがスマホに届いたあとにアカウントの容量を空けます。

## プライバシー

サービスは送った各トレントとあなたのIPアドレスを確認できます。ピアが見るのはサービスであり、あなたではありません。Debridでは、マグネットリンクがピア経由で参照されることはありません。

## 制限

- Debridサービスはトレントを拒否したり、枠が埋まっていたり、停止していたりすることがあります。その場合Maglevは代わりに直接ダウンロードすることを提案します。
- サービスを切断すると、それを使っていた転送が止まります。未完了のファイルはダウンロードに残り、何も削除されません。
- Debridが扱うのはトレントです。ファイルと動画のリンクは通常どおりダウンロードされます。
