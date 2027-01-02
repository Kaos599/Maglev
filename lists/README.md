# Source lists

`sources.json` is the file Maglev checks once a day for search source addresses, on/off switches and warnings, the default trackers and the default ad block list addresses. The format is in `docs/NATIVE_CONTRACT.md` section 31.1.

## Editing

1. Change `sources.json` in a pull request. A provider id that Maglev doesn't know is ignored, and so is a field that fails its check.
2. Raise `serial` (UTC `yyyymmddNN`, for example `2026111402`). An app only applies a file whose serial is higher than the one it already has, so a lower serial never takes effect.
3. Set `generatedAt` to the time of the change.

## Publishing

When the change reaches `main`, `pages.yml` signs the file with the `LISTS_SIGNING_KEY` secret and publishes `sources.json` and `sources.json.sig` under `/lists/` on the site. Without the secret nothing is published. An app drops a file whose signature doesn't verify.

## Updating the Ext results table

Only the `ext` entry in `sources` accepts an optional `recipe`. The defaults look like this.

```json
{
  "version": 1,
  "tableClass": "search-table",
  "titleClass": "torrent-title-link",
  "idClass": "search-magnet-btn"
}
```

Provide all four fields exactly. Each class name is one literal token of up to 64 ASCII characters, starting with a letter or underscore and containing only letters, digits, underscores or hyphens. The reader still controls the elements, attributes, links and result limits. A recipe cannot supply code, URLs or request options.

Test the updated table, links and IDs against a saved page with `node scripts/test-ext-selectors.js` and `node scripts/test-list-recipes.js`. Publish only after the APK that understands the format is available. Older clients ignore the field and keep the file serial, so publish a higher serial for upgraded clients if needed. To restore earlier names, publish them under a newer serial. Omitting the recipe or supplying an invalid one in a newer accepted file restores the built-in names. A failed signature, stale file or storage failure leaves the applied layout in place.
