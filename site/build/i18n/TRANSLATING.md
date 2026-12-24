# Translating the Maglev site

Each language is one file: `site/build/i18n/<code>.json`. It has the same flat
keys as the English template, so a missing or invented key is caught by a
script instead of shipping English inside a translated page.

```bash
node -e "import('./site/build/i18n-lib.mjs').then(({template})=>{const fs=require('fs');const C=JSON.parse(fs.readFileSync('site/build/content.json','utf8'));const cmp=JSON.parse(fs.readFileSync('site/build/compare.json','utf8'));fs.writeFileSync('site/build/i18n/_template.json',JSON.stringify(template(C,cmp),null,2)+'\n')})"
node site/build/check-i18n.mjs <code>
```

`_template.json` is generated and not committed. `_previous.json` holds the
earlier compact-page translations; reuse their wording where it still fits.

## File shape

```json
{
  "code": "fa",
  "hreflang": "fa",
  "dir": "rtl",
  "label": "فارسی",
  "title": "30-70 columns, unique, natural, mentions APK on the landing page",
  "description": "120-160 columns, unique, natural, says what the app does",
  "strings": { "chrome.skip": "...", "home.hero.title": "...": "..." }
}
```

`code`, `hreflang`, `dir` and `label` must match `site/build/i18n.json`.
Lengths are counted in columns: a CJK character counts as two, so a title of
15-35 Chinese/Japanese/Korean characters is the same visual length as 30-70
Latin ones.

## Facts (never invent, never contradict)

- Maglev is a free, open-source Android downloader for video pages, files,
  magnet links and torrents. Licence GPL-3.0. Android 7.0 or later.
- Official builds come from GitHub Releases and Obtainium. It is not on Google
  Play yet. There is no mod APK, and none is needed: every feature is free.
- No ads, no tracking, no account.
- Torrent playback opens an installed external player such as VLC. Maglev has
  no built-in torrent video player.
- Video and audio come from 1,000+ yt-dlp sites. Subtitles: 22 external
  sources. Torrent search: 40+ sources. HTTP files: up to 32 parts. Debrid is
  optional: TorBox, AllDebrid, Real-Debrid, Offcloud.
- Default folder: `Download/Maglev`.

## Keep untranslated, exactly

`Maglev`, `APK`, `Android`, `GitHub`, `GitHub Releases`, `Obtainium`, `yt-dlp`,
`VLC`, `GPL-3.0`, `HLS`, `DASH`, `RSS`, `Wi-Fi`, `TorBox`, `AllDebrid`,
`Real-Debrid`, `Offcloud`, `Pixelarticons`, `Inter`, `Silkscreen`, `SHA-256`,
app names in the comparison table, every URL, every APK filename, and every
`{{PLACEHOLDER}}`.

Markdown links look like `[text](url)`. Translate the text, keep the URL byte
for byte, and never add or remove a link.

## Voice

Plain, helpful, calm. No marketing hype, no exclamation marks, no emoji. Match
what the English source says, no more: do not add features, promises or
opinions. Short sentences read better than literal word-for-word copies.

## Right-to-left (fa, ur, ar)

- Write natural RTL text; `<html dir="rtl">` is set by the build.
- Wrap Latin parentheticals and risky LTR tokens (versions, URLs, APK names)
  in Unicode isolates: U+2066 (LRI) before, U+2069 (PDI) after, for example
  `⁦(Opus, M4A, MP3)⁩` or `⁦v2.1.1⁩`.
- Do not put an isolate around a whole sentence or around ordinary inline
  brand names.
- The footer stays `dir="ltr"` by design.

## Persian (fa)

Use the half-space (ZWNJ, U+200C): `متن‌باز`, `فایل‌های`, `پرسش‌های`,
`جست‌وجو`, `می‌کند`, `نمی‌شود`, `ها‌ی`. The checker lists suspicious words.

## Chinese, Japanese, Korean

Prefer the script's own punctuation (、。「」 for zh/ja), keep one space or none
around Latin tokens as that script normally does, and keep the English in
parentheses where the source uses it for a technical term.
