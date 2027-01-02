# Search source lists

A list limits the sources asked for a search. Changing the list leaves global source settings and watches alone. Two lists and three sources cover overlapping and disjoint choices. An empty set of members represents an unused name. The eligible set abstracts global switches, category, availability and adult settings.

## States

```mermaid
stateDiagram-v2
  [*] --> All
  All --> List: Apply a list and category
  List --> List: Edit active list and resubmit, or switch
  List --> All: Delete active list, choose All or open a watch
```

## Rules

- `NoReplay` requires fresh input after source settings, the signed list or active list membership change. Deletion clears the query before returning to All. Renaming follows the edited list and requires fresh input. Editing another list leaves the selection alone. An unchanged disabled web row has no effect.
- `WatchScope` permits a watch only when it can use the same sources as Search.

- `TypeOK` requires the selected name to exist.
- `EligibleOnly` excludes disabled, missing and incompatible sources.
- `MembersOnly` prevents widening an empty match.

## Designs tried

`SourceLists.cfg` intersects the two sets. `EmptyFallback.cfg` incorrectly asks all eligible sources when no member qualifies. Saving a list in Settings leaves the active search alone. The shortest failure now takes four steps. Save a disjoint list, stage it in Filters, apply the choice, then search. The fallback asks a nonmember and breaks `MembersOnly`.

## Actions and the code they stand for

| Action | Code |
| --- | --- |
| Save, Delete | components/search/SourceLists.tsx commits the draft via utils/prefs/sourceLists.ts. Edits happen under Search sources. Cancelling has no effect. |
| Stage, Dismiss, Apply | app/(tabs)/search.tsx keeps all filters, including Reset, local until Apply. Only the list and category change which sources can receive the query. Result kind, sort and name searches are local projections and leave the model variables unchanged. The result kind filter can suppress Watch because a background watch cannot reproduce that filter. A new watch or assistant query dismisses any open draft. The model represents each category by its set of available sources. Closing without applying keeps the current scope. Opening a watch excludes web sources from the query while keeping them in the editor. |
| ChangeSources | Search cancels the request, keeps the category and waits for fresh input. |
| Submit | Editing or submitting the query authorizes the current sources. |
| Watch | Search hides Watch for a saved list, Adult category or different background recipients. The background task rejects older Adult watches before reading keys. |
| Search | utils/search/sourceLists.ts narrows enabled IDs before the aggregator applies category and safety checks. |

Run `node scripts/check-models.js specs/search-source-lists --jobs 2` and `node scripts/test-search-source-lists.js`.
