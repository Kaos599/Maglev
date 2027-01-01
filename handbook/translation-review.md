# Translation review

AI writes the first draft of a language. One native reviewer per language then checks each message in Weblate and does one of three things:

- **Approve** it as it is.
- Correct it and approve it.
- Mark it **Needs editing** and leave a comment saying what is wrong.

Review in this order:

1. Sensitive messages: every group in `SENSITIVE_FLOWS` in `scripts/check-translation-batch.js` (deleting, permissions, privacy, passwords, backups and payments).
2. Everyday screens.
3. Everything else.

A language may ship marked **Experimental** once all its sensitive messages are approved. The label goes when every message is approved and the language's screens were checked on a phone. To drop it, set that language to `false` in `experimentalLanguages` in `constants/languageCopy.ts`.

## Weblate settings

- Reviews on.
- Machine translation services off.
- Translations arrive as pull requests into `dev`.

## Messages marked Needs editing

A message marked Needs editing must show English until it is fixed, so the import step has to leave it out. **This is not built yet.** `scripts/import-translations.js` leaves out a message only when its English has changed, and the exported files don't reliably say which messages are marked. Until it is built, remove each marked message from the imported files by hand before merging.

Keep one Weblate batch for each locale: `es`, `ko`, `zh-Hans`, `zh-Hant` or `ja`. Retain the reviewed exports, the English commit ID, and references to the Weblate records.

## Prepare a batch

Stage the reviewed strings outside the app catalog and Android resource directories. Copy the nested UI JSON and Android `strings.xml` entries from the approved exports. The files should contain exactly the reviewed subset. Use `{}` for an empty UI component and `<resources/>` for an empty Android component.

Create a review JSON file with the following fields.

| Field | Value |
| --- | --- |
| `locale` | `es`, `ko`, `zh-Hans`, `zh-Hant` or `ja` |
| `sourceRevision` | Full Git commit ID of the English source Weblate used |
| `translator`, `reviewer` | Each has an `id` and `evidence`, a link or reference to the specific activity record. For an AI draft, `translator` names the draft (for example `ai-draft` and the commit that added it). `reviewer` is the native reviewer's Weblate account. They may be the same person |
| `ui`, `android` | Objects keyed by stable message ID. Each entry has `source` and `target` with the exact reviewed English and translated values. |

Use dotted UI IDs such as `demo.label` and Android IDs such as `string.maglev_demo_label`. Use the base ID for a UI plural, such as `demo.items` for `items_one` and `items_other` under `demo`. Use `plurals.maglev_demo_items` for an Android plural. In both cases, `source` and `target` are objects keyed by plural category. Include every English form and all target forms. Spanish uses `one`, `many` and `other`. Korean, Chinese and Japanese use `other`.

Copy UI text exactly, including spaces and placeholders. Preserve the set of UI placeholder names. For Android, decode XML entities such as `&amp;` into `&` in the JSON record and retain Android escapes such as `\'` and `\n`. Preserve each Android placeholder’s argument index, type, width, precision and number of occurrences. The word order can change.

## Check the batch

```sh
node scripts/check-translation-batch.js review.json staged-ui.json staged-android.xml
```

The validator compares each reviewed English value with the cited commit and the checkout. It compares the staged targets with the review record and checks placeholders and plural forms. The sensitive flows listed in the script require every matching key in the same batch, including Android keys where listed. If a key is shared across sensitive flows, include all affected flows in the same batch. When English changes within a reviewed flow, refresh its review as a group. Update the trusted group definitions when a change adds or moves copy in one of those flows.

For a source-only pilot queue, call `missingSensitiveReviewKeys({ ui, android }, { ui: uiIds, android: androidIds })` from the script. The first argument holds the English JSON and XML text. The selected IDs use the same stable keys as the review record. The function lists the additional keys required by the sensitive flows.

Before importing, the maintainer opens the referenced Weblate records and verifies the reviewer, their language expertise, and approval for the exact strings. The local checker validates the evidence fields and their matching text. See the [translation design](designs/translation-base.md#phase-2-the-first-real-language).

## Check a whole language before its label goes

Download the complete UI and Android files in their original formats. Keep each language's review records in a separate directory. Run the check against the exact files intended for the test build.

```sh
node scripts/check-translation-batch.js --complete zh-Hans staged/zh-Hans.json staged/zh-Hans/strings.xml reviews/zh-Hans/*.json
node scripts/check-translation-batch.js --complete es staged/es.json staged/es/strings.xml reviews/es/*.json
```

Every current English message must have exactly one review record across the batches. Keep all keys for a sensitive decision together in one record. Different records can cite different English commits if their messages and sensitive groups still match. A new English message, an overlapping review, a different language or an edit to either export fails the check. Remove superseded records from the input directory and keep them in the review history.

This command only reads files. It cannot confirm the reviewers' identities or replace the phone check. Run it before removing a language's Experimental label. Unfinished translations do not block an English release.
