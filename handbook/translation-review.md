# Translation review

[Translate Maglev](../TRANSLATING.md) covers the contributor steps. Maintainers review one language at a time across **App UI** and **Android**. Keep the English revision, both exports and links to the review records.

## Which translations reach users?

- **Maglev PR** (`MAGLEV_APP_VARIANT=pr`) lets testers explicitly select a draft in Settings → General → Language. Try Spanish (`es`), Korean (`ko`), Simplified Chinese (`zh-Hans`), Traditional Chinese (`zh-Hant`) or Japanese (`ja`). **Phone's language** must never select a draft automatically.
- **Release builds** use English and the languages in `reviewed/languages.json`. A native reviewer must approve every sensitive message in both components before the language can appear. Review deletion, permissions, privacy, passwords, backups and payments first. See `SENSITIVE_FLOWS` in `scripts/check-translation-batch.js` for the exact groups.
- An **Experimental** language can still show English for unreviewed messages. Require full review and a phone check before setting its entry in `experimentalLanguages` in `constants/languageCopy.ts` to `false`.

## Connect the repository

Check the [hosted project](https://hosted.weblate.org/projects/maglev/) against these settings when changing branches. Committing a configuration change here does not change the hosted project.

| Component | Format | English source | Translation files |
| --- | --- | --- | --- |
| App UI | i18next JSON v4 | `locales/en.json` | `locales/*.json` |
| Android | Android strings | `values/strings.xml` | `values-*/strings.xml` |

Android paths are relative to `modules/maglev-engine/android/src/main/res/`. Check that Chinese maps to `values-b+zh+Hans` and `values-b+zh+Hant`. Keep reviews enabled, limit approval to reviewers and leave machine translation services off. Keep generated files under `reviewed/` outside both masks.

1. Check [both component records](https://hosted.weblate.org/api/projects/maglev/components/) individually. They originally used independent repositories on the `feature/i18n-english-base` branch with blank push branches. Public translation counts cannot tell you whether either repository has pending changes. Pause edits on both components. Record the [repository and push branches](https://docs.weblate.org/en/latest/admin/projects.html#repository-branch), export pending work and preserve outstanding commits. Reconcile those changes with the proposed branch before switching.
2. Set both repository branches to `feature/app-languages` once that branch contains the reviewed integration. Recheck both masks and English paths against the table. Verify the destination for each component before enabling pushes. Keep writes on dedicated translation branches and review the changes in a PR against `dev`. Never allow direct pushes to `dev` or `main`.
3. Pull the selected revision in Weblate. Compare both English sources and the five locale mappings. Spot-check approved messages, **Needs editing** and plural forms against the exports. If anything is missing, pause the switch, restore the previous branch settings and reconcile the exports before reopening edits.
4. After the integration PR merges, preserve any new work from both repositories. Move the source to `dev` with separate translation push branches and repeat the checks before deleting `feature/app-languages`.

## Sync a language

1. After a UI copy change run `node scripts/export-catalog.js` and commit `locales/en.json` with the change. Edit Android English in `values/strings.xml` directly. Confirm Weblate has pulled that revision.
2. A native reviewer can approve a draft, correct and approve it, or mark it **Needs editing** with a comment. Check the reviewer and the exact text in the activity records. Bring the matching translation files into the checkout through the translation PR.
3. Run the following from the repository root, replacing `es` with the language under review.

```sh
node scripts/import-translations.js --sync es
node scripts/import-translations.js --check
node scripts/import-translations.js --check-live es
```

The sync reads [Weblate units](https://docs.weblate.org/en/latest/api.html) from both components. Only **Approved** (state 30) counts. The snapshot stores unit IDs and digests. A message reaches the generated catalog only if its English and translation match the checkout and the language passes the sensitive message check. The sync refreshes one live snapshot and regenerates release files for all languages from their snapshots. Inspect the changes under `reviewed/` before committing. Commit `reviewed/approved/<locale>.json` when present, `reviewed/locales/`, `reviewed/android/` and `reviewed/languages.json` together.

`--check` compares the checked-in files offline. It cannot detect a revoked approval on Weblate. Run the read-only `--check-live` for each affected language before merging an approval change and for every included language before shipping. Stop on missing access, an incomplete response or a mismatch. Keep credentials out of commits and logs.

If approval changes, sync again and review the removals. A stale sensitive message should take the language out of the release list. Check the English fallback on a phone, including Android notifications after restarting the app. To undo a bad import, revert its generated files together and repeat both checks. Never restore a revoked approval just to make a build pass.

## Prepare a batch

Keep separate evidence for human review. The following local checks validate the files against that evidence. They do not publish translations or replace the live check.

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
