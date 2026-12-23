# トラブルシューティングの診断チェックリスト

_Maglevのダウンロードが始まらない、途中で止まる、Waitingで固まる、エラーメッセージで失敗するときに確認したい7つの項目を順にまとめました。_

Maglevで問題が起きたら、次の項目を順に確認してください：

1. **Maglevを更新する。** **Settings → Updates → Check for updates**を開き、新しいリリースがあればインストールします。
2. **動画サポートを更新する。** **Settings → Video sites**を開き、**Check now**または**Update now**をタップします。サイトは頻繁に変わるため、新しいyt-dlpで多くの壊れたリンクが直ります。
3. **別の画質かAudio onlyを試す。** サイトが壊れた形式を配信していても、他の形式なら動作することがあります。
4. **一時停止のルールを確認する。** **Settings → Network**、**Settings → Power**、**Settings → Scheduling**を開き、Wi-Fi only、VPN only、バッテリー制限、スケジュールが転送を保留していないか確認します。
5. **別のネットワークを試すか、VPNをオフにする。** サイトによってはVPNのアドレスを制限したりブロックしたりします。
6. **Maglevのブラウザでページを開く。** Browserタブをタップして、ページがログインや確認を求めていないか、ライブまたは保護されたストリームしか再生されないかを確認します。
7. **バグを報告する。** それでも失敗する場合は、**Settings → About → Report a bug**を開きます。[バグの報告](/maglev/docs/troubleshooting/report-a-bug)をご覧ください。

## その他のヘルプ

- [よくある問題](/maglev/docs/troubleshooting/common-problems)
- [バックグラウンドでダウンロードが止まる](/maglev/docs/troubleshooting/background)
- [ダウンローダーが起動しない](/maglev/docs/troubleshooting/app-wont-start)
- [エラーメッセージ一覧](/maglev/docs/errors)
