---
title: "速度、キュー、共有"
description: "Maglevでダウンロードとアップロードの速度上限、トレントごとの接続数、同時実行数、トレントの共有を止める自動ルールを設定する方法を説明します。"
sidebar:
  order: 15
---

<div class="maglev-tldr">
  <strong>要点：</strong><strong>Settings → Speed and sharing</strong>で、速度上限、同時に実行する転送数、トレントの共有を止めるタイミングを設定します。
</div>

トレントとリンクの速度は、接続環境、ファイルを共有している人、Maglevの設定によって決まります。関連する設定は**Settings → Speed and sharing**と**Settings → Network**にあります。

## 速度

- **Download limit**と**Upload limit**はMaglevが出せる最大速度を制限します。数値か**Unlimited**を選びます。
- **Connections per torrent**は1つのトレントが接続できるピア数です。多いと混雑したトレントで役立つことがありますが、バッテリー消費が増えます。

速度上限はすべてに適用されます。リンクのダウンロード1つについては、そのシートでも上限を設定できます。

## キュー

- **Active downloads**は同時に実行するトレント数です。あふれたものはキューで待ちます。
- **Sharing at once**は同時に共有できる完了済みトレントの数です。
- **Give up on a stuck torrent after**は、誰も見つからないトレントの枠を解放します。**Keep trying**付きで「No one is sharing this yet」と表示されます。
- **Stop when done**は完了したトレントを共有せずに停止します。
- **Share until I have uploaded N× the size**と**Share for at most**は、選んだ比率または時間で共有を止めます。

トレントごとの⋮メニューから、そのトレントだけこれらの設定を上書きできます。

## シードとモバイルデータ

シードとは、すでに持っている部分をほかの人へアップロードすることです。アップロード回線を使い、モバイルデータではデータ通信量を消費します。モバイルデータで共有してよいかは**Settings → Network**の**Share on mobile data**で決まります。**Wi-Fi only**と**Only download over a VPN**も転送を保留し、カードはどのルールで保留されているかを示し、**Resume anyway**を用意します。

## ピア、トラッカー、ポート

- **Peers**はファイルを持っているほかの人です。**Seeders**はファイル全体を持っています。
- **Trackers**はピア同士が出会うのを助けます。**DHT**と**Local peer discovery**はトラッカーなしでピアを見つけます。
- **Incoming port**、**UPnP**、暗号化、IPブロックリストは**Settings → Network → Advanced**にあります。変更するとダウンローダーの再起動を求められます。

## 速くするには

1. シーダーが少ない：トレントを開き、ピアとトラッカーを確認します。
2. 一時停止ルール：保留理由を書いたカードがないか見ます。
3. 速度上限、または同時実行のダウンロードが多すぎる。
4. Wi-FiやVPNの条件、または接続が弱い。
5. ソース自体が遅い。別の結果を試します。
