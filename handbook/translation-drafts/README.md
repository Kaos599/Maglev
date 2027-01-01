# App translation drafts

These AI-generated drafts are for native speakers to review. A second AI pass compared each one with the English and corrected it. None of the five languages has human approval here. These files preserve the original review material. Use [Weblate](../../TRANSLATING.md) for ongoing corrections and the [review guide](../translation-review.md) for release imports. Editing a snapshot here does not change the app.

| Language | App UI | Android |
| --- | --- | --- |
| Korean | [ko.json](locales/ko.json) | [strings.xml](android/values-ko/strings.xml) |
| Simplified Chinese | [zh-Hans.json](locales/zh-Hans.json) | [strings.xml](android/values-b+zh+Hans/strings.xml) |
| Traditional Chinese (Taiwan terminology) | [zh-Hant.json](locales/zh-Hant.json) | [strings.xml](android/values-b+zh+Hant/strings.xml) |
| Spanish | [es.json](locales/es.json) | [strings.xml](android/values-es/strings.xml) |
| Japanese | [ja.json](locales/ja.json) | [strings.xml](android/values-ja/strings.xml) |

Each language covers the same 6,692 UI messages and 580 translatable Android resources. Compare by key against the [English UI](https://github.com/Kaos599/Maglev/blob/1b6769fc97a6f320b7bbe162bb3ce6ff08f7b653/locales/en.json) and [English Android resources](https://github.com/Kaos599/Maglev/blob/1b6769fc97a6f320b7bbe162bb3ce6ff08f7b653/modules/maglev-engine/android/src/main/res/values/strings.xml) at the source revision. Plural forms vary by language. The read-only brand stays in English.

## Where to start

- **Every language:** messages about removing, deleting and clearing. On the Files tab of a torrent, the button says "Remove" in English and deletes the files from the phone (`transfers.actions.remove`).
- **Japanese:** `transfers.detail.priority.first`, `sortByType.toggle.title`, `foundTray.title`, `settingsA.network.onlyDownloadOverAVPN`, `passwords.export.body`, `stats.forget.body`, `signIn.ytRisk`, `debridSheet.disconnectBody` and `subtitles.privacyLine`.
- Some messages take an English word from the app, such as the name of an action or a side of the screen. Those need a change in the app before they read well in any language.

## Reviewing a translation

1. Compare the text with the English source and the current screen. Flag any changed English meaning before reusing a translation.
2. Check the whole interaction, especially whether an action removes a list entry, deselects items or deletes files. Preserve placeholders, plural forms and the separators between search terms.
3. In Weblate, approve each message, correct and approve it, or mark it Needs editing with a comment. One native reviewer per language is enough. The order and what may ship are in [translation review](../translation-review.md).
4. Use reviewed exports for a test build and verify the result on a phone. These files carry no approval records.
