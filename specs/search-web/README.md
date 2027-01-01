# Web sources

One source can be a public directory, a file search page or a website shortcut. Saving it leaves it off.
Test requests the page once, using the displayed sample for search pages.
Only searches on the Search screen may send the user's query.

```mermaid
stateDiagram-v2
  [*] --> Absent
  Absent --> Off: Save
  Off --> On: Turn on
  On --> Off: Turn off
  On --> On: Search, test or open website
  Off --> Off: Test
  Off --> Absent: Remove
  On --> Absent: Remove
```

## Rules

| Rule | In plain words |
|---|---|
| TypeOK | State, kind and request are known values. |
| ExplicitConsent | Only an enabled source receives a real query. |
| LocalFilter | A directory never receives a search term. |
| NoDeletedRequests | A removed source receives no new requests. |
| WebsiteOnlyFromOpen | A website shortcut receives terms only when the user opens it. |
| BackgroundQuiet | A background search makes no web request. |

## Actions and the code they stand for

Save, Toggle and Remove are the actions in `components/search/WebSources.tsx`
persisted by `utils/prefs/webSources.ts`. Test uses `testProvider`.
Request uses `components/search/extra.ts` and `utils/search/web.ts`.
OpenWebsite uses the explicit destination picker on Search. The model covers dispatch decisions. A request already sent cannot be recalled.
The offline checks in `scripts/test-search-web.js` cover parsing, transport and URLs.

Run `node scripts/check-models.js specs/search-web --jobs 2`.

## File import

WebImport starts with the picker idle. Reading a file can only lead to an offline
preview or back to idle. Closing the sheet cancels pending results. Confirm saves
the entire reviewed group off in one write. A failed save leaves the preview
open. The existing WebSources model covers enabling each site later.

- NoEarlyWrite keeps preview and cancellation free of writes.
- AllReviewed requires a complete, confirmed list before publication.

SearchChoices checks that Back unwinds the source editor and import review, that the clear action requires confirmation and that the risky-source warning replaces the preview in the same window.

Legacy display names with directional marks are cleaned and their source is turned off for review. Preserve the source ID and valid address across unrelated edits.
