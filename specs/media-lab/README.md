# Media search

Two submissions cover a request that finishes after its replacement, including a second search of the same provider. A request is a pair of submission number and provider. Each successful response represents one or more validated, public results. A failure represents a provider with no usable result. The response parser enforces the actual URL rules.

| Action | Implementation |
|---|---|
| Submit | `app/(tabs)/search.tsx` hosts `components/search/MediaLab.tsx`. Only an explicit submission with a query starts work for selected providers. |
| Invalidate | Edits, provider changes, Stop, blur and unmount (including switching off the search provider picker) invalidate the active request IDs. `MediaLabSearch.kt` cancels matching work. Late replies can still arrive. |
| Reply | `utils/search/mediaLab.ts` and the screen accept results only for the current search. Each provider settles independently. |
| Add | A tap on a valid current result opens Add a link. No search action starts a download or inspects formats. |

The picker is enabled by default. Disabling it unmounts media search, drops the selected provider and closes the picker. The query remains an unsubmitted draft. Only an explicit file search or an edit can send it to file sources. Switching back on starts in files and never resubmits a query.

ExplicitSearch limits work to submitted requests. CurrentOnly rejects stale updates. KeepSuccesses and FailuresAreLocal preserve each provider's outcome independently. ExplicitAdd ties each handoff to a user action on a valid result. The handoff history exists only in the model.

Run `node scripts/check-models.js specs/media-lab --jobs 2`.

Paging models one provider over three pages and four request IDs. More issues one request only when idle and unfinished. Pause covers cancellation and a failed response. A successful reply advances the cursor once. Earlier rows survive loading, cancellation and retry. A stale response cannot change an idle search. Each provider advances independently, and the shared button waits for all requests in a batch to settle. Android enforces the real page limit and reads one extra row for lookahead.

When one provider fails, Try again repeats only failed pages. A successful provider waits at its current cursor for Load more.
