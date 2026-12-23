# 対応している動画・音楽・ファイルサイト

_Android版Maglevが名前で認識する動画、音楽、写真、クラウド共有サイトと、yt-dlpの動画サポートが千以上のサイトを扱う仕組みを説明します。_

Maglevは千以上のサイトに対応する動画サポート（yt-dlp）で動画を読み取ります。完全な一覧は[yt-dlpの対応サイトリスト](https://github.com/yt-dlp/yt-dlp/blob/master/supportedsites.md)をご覧ください。そこで**Currently broken**とされているサイトは、yt-dlpが更新されるまで動作しません。

ほとんどの公開動画は動作しますが、サイトによっては変更されて動画サポートが更新されるまで使えなくなります。MaglevはWi-Fiで動画サポートを自動更新します。

## Maglevが名前で認識するサイト

| サイト | ドメイン | 種類 |
|---|---|---|
| Audiomack | `audiomack.com` | Music / Audio |
| Bandcamp | `bandcamp.com` | Music / Audio |
| Bilibili | `bilibili.com`, `b23.tv` | Video / Post |
| Bluesky | `bsky.app` | Video / Post |
| Facebook | `facebook.com`, `fb.watch` | Video / Post |
| Flickr | `flickr.com` | Video / Post |
| Instagram | `instagram.com` | Video / Post |
| JioSaavn | `jiosaavn.com`, `saavn.com` | Music / Audio |
| LinkedIn | `linkedin.com` | Video / Post |
| Pinterest | `pinterest.com`, `pin.it` | Video / Post |
| Reddit | `reddit.com` | Video / Post |
| Rumble | `rumble.com` | Video / Post |
| Snapchat | `snapchat.com`, `story.snapchat.com` | Video / Post |
| SoundCloud | `soundcloud.com`, `on.soundcloud.com` | Music / Audio |
| Streamable | `streamable.com` | Video / Post |
| TikTok | `tiktok.com` | Video / Post |
| Tumblr | `tumblr.com` | Video / Post |
| Twitch | `clips.twitch.tv`, `twitch.tv` | Video / Post |
| Vimeo | `vimeo.com` | Video / Post |
| VK | `vk.com`, `vk.ru`, `vkvideo.ru` | Video / Post |
| X | `x.com`, `twitter.com` | Video / Post |
| YouTube | `youtube.com`, `youtu.be` | Video / Post |
| YouTube Music | `music.youtube.com` | Music / Audio |

## 写真の投稿

Maglevは**Instagram**、**X**、**Bluesky**、**Pinterest**、**Tumblr**、**Flickr**の公開投稿から写真を保存できます。ダウンロードオプションのシートで**Photo**、**Video**、**Audio**、**All**を切り替えます。

## クラウド共有リンク

Maglevは**Google Drive**、**OneDrive**、**SharePoint**、**MediaFire**の公開共有リンクを認識します。非公開のリンクや回数制限のあるリンクは、ブラウザで開く必要があることがあります。

## アカウントが必要なサイト

サインインを求めるサイトでは、**Settings → Video sites → Sites that use your account**を開きます。プライベートブラウジングはアカウントのCookieをブロックします。CookieやCookieを含むバックアップを決して共有しないでください。
