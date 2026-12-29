# Translation review

Keep one Weblate batch for each locale, `es` or `zh-Hans`. A native translator writes the translation and a different native reviewer approves it in Weblate. Keep machine translation disabled. Retain the reviewed exports, the English commit ID, and references to both people's Weblate records. If a reviewer rewrites a message, ask another native speaker to approve the edit.

## Prepare a batch

Stage the reviewed strings outside the app catalog and Android resource directories. Copy the nested UI JSON and Android `strings.xml` entries from the approved exports. The files should contain exactly the reviewed subset. Use `{}` for an empty UI component and `<resources/>` for an empty Android component.

Create a review JSON file with the following fields.

| Field | Value |
| --- | --- |
| `locale` | `es` or `zh-Hans` |
| `sourceRevision` | Full Git commit ID of the English source Weblate used |
| `translator`, `reviewer` | Each has an `id` with their Weblate account ID and `evidence` with a link or reference to their specific activity record |
| `ui`, `android` | Objects keyed by stable message ID. Each entry has `source` and `target` with the exact reviewed English and translated values. |

Use dotted UI IDs such as `demo.label` and Android IDs such as `string.maglev_demo_label`. Use the base ID for a UI plural, such as `demo.items` for `items_one` and `items_other` under `demo`. Use `plurals.maglev_demo_items` for an Android plural. In both cases, `source` and `target` are objects keyed by plural category. Include every English form and all target forms. Spanish uses `one`, `many` and `other`. Simplified Chinese uses `other`.

Copy UI text exactly, including spaces and placeholders. Preserve the set of UI placeholder names. For Android, decode XML entities such as `&amp;` into `&` in the JSON record and retain Android escapes such as `\'` and `\n`. Preserve each Android placeholder’s argument index, type, width, precision and number of occurrences. The word order can change.

## Check the batch

```sh
node scripts/check-translation-batch.js review.json staged-ui.json staged-android.xml
```

The validator compares each reviewed English value with the cited commit and the checkout. It compares the staged targets with the review record and checks placeholders and plural forms. The sensitive flows listed in the script require every matching key in the same batch, including Android keys where listed. If a key is shared across sensitive flows, include all affected flows in the same batch. When English changes within a reviewed flow, refresh its review as a group. Update the trusted group definitions when a change adds or moves copy in one of those flows.

For a source-only pilot queue, call `missingSensitiveReviewKeys({ ui, android }, { ui: uiIds, android: androidIds })` from the script. The first argument holds the English JSON and XML text. The selected IDs use the same stable keys as the review record. The function lists the additional keys required by the sensitive flows.

Before importing, the maintainer opens the referenced Weblate records and verifies the people, independence, language expertise, and approval for the exact strings. The local checker validates the evidence fields and their matching text. The first release also requires full current approval for both components and a phone screenshot pass in that language. See the [translation design](designs/translation-base.md#phase-2-the-first-real-language).
