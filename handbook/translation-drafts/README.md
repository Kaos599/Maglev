# App translation drafts

These AI-generated drafts are for native speakers to review. None of the four languages has human approval here. These files are outside the app catalogs and Android resource directories. Merging them leaves the app's language choices unchanged.

| Language | App UI | Android |
| --- | --- | --- |
| Korean | [ko.json](locales/ko.json) | [strings.xml](android/values-ko/strings.xml) |
| Simplified Chinese | [zh-Hans.json](locales/zh-Hans.json) | [strings.xml](android/values-b+zh+Hans/strings.xml) |
| Traditional Chinese (Taiwan terminology) | [zh-Hant.json](locales/zh-Hant.json) | [strings.xml](android/values-b+zh+Hant/strings.xml) |
| Spanish | [es.json](locales/es.json) | [strings.xml](android/values-es/strings.xml) |

Each language covers the same 6,692 UI messages and 580 translatable Android resources. Compare by key against the [English UI](https://github.com/Kaos599/Maglev/blob/1b6769fc97a6f320b7bbe162bb3ce6ff08f7b653/locales/en.json) and [English Android resources](https://github.com/Kaos599/Maglev/blob/1b6769fc97a6f320b7bbe162bb3ce6ff08f7b653/modules/maglev-engine/android/src/main/res/values/strings.xml) at the source revision. Plural forms vary by language. The read-only brand stays in English.

## Reviewing a translation

1. Compare the text with the English source and the current screen. Flag any changed English meaning before reusing a translation.
2. Check the whole interaction, especially whether an action removes a list entry, deselects items or deletes files. Preserve placeholders, plural forms and the separators between search terms.
3. In Weblate, approve each message, correct and approve it, or mark it Needs editing with a comment. One native reviewer per language is enough. The order and what may ship are in [translation review](../translation-review.md).
4. Use reviewed exports for a test build and verify the result on a phone. These files carry no approval records.
