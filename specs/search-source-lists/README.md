# Search source lists

A list limits the sources asked for a search. Changing the list leaves global source settings and watches alone. Two lists and three sources cover overlapping and disjoint choices. An empty set of members represents an unused name. The eligible set abstracts global switches, category, availability and adult settings.

## States

```mermaid
stateDiagram-v2
  [*] --> All
  All --> List: Save or pick
  List --> List: Edit or switch
  List --> All: Delete active list, choose All or open a watch
```

## Rules

- `NoReplay` requires fresh input after source settings or the signed list change. An unchanged disabled web row has no effect.
- `WatchScope` permits a watch only when it can use the same sources as Search.

- `TypeOK` requires the selected name to exist.
- `EligibleOnly` excludes disabled, missing and incompatible sources.
- `MembersOnly` prevents widening an empty match.

## Designs tried

`SourceLists.cfg` intersects the two sets. `EmptyFallback.cfg` incorrectly asks all eligible sources when no member qualifies. Save a disjoint list and search to break `MembersOnly`.

## Actions and the code they stand for

| Action | Code |
| --- | --- |
| Save, Delete | components/search/SourceLists.tsx commits the draft via utils/prefs/sourceLists.ts. Cancelling has no effect. |
| Pick | app/(tabs)/search.tsx selects a list for this screen. Opening a watch excludes web sources from the query while keeping them in the editor. |
| ChangeSources | Search cancels the request, keeps the category and waits for fresh input. |
| Submit | Editing or submitting the query authorizes the current sources. |
| Watch | Search hides Watch for a saved list, Adult category or different background recipients. The background task rejects older Adult watches before reading keys. |
| Search | utils/search/sourceLists.ts narrows enabled IDs before the aggregator applies category and safety checks. |

Run `node scripts/check-models.js specs/search-source-lists --jobs 2` and `node scripts/test-search-source-lists.js`.
