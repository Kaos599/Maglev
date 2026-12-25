# Private indexer results

This model follows one info hash across provider arrivals, metadata prefetch, and Add. An explicit private flag and private or semi-private indexer markers all select the private policy. A private row with no valid tracker opens with its own .torrent link. With neither, its hash can suppress a public duplicate but the row cannot start Add or prefetch, because it could never find peers without public discovery. A same-hash private row carrying a valid tracker or a .torrent link can make the result actionable again. A row from an indexer that omits privacy opens as it is, even without a tracker.

Provider results can arrive together or late. Only a query limited to public sources can start a speculative metadata lookup. A custom source or an applied-list endpoint outside the shipped mirrors closes that gate from the beginning, including when its first reply is pending or challenged. An unknown or private result closes the gate too. Manual Add still uses the winning row and its supplied source. A public prefetch can finish before or after its selected source changes. When a new winner is published, its predecessor's pending read enters cancellation immediately. The cancellation reply and settlement of the old lookup can come in either order. A reply can mean the lookup hasn't registered yet. A different-source lookup for the same hash waits for both events. Add can claim a pending or completed read only for its exact source. Add uses the current winner at admission even if the preview was prepared earlier. Share and Copy can only release a public link. A private winner arriving before dispatch blocks the export even when its tracker makes it actionable for Add. Share links are constructed independently of Add's tracker and exact metadata URLs.

- `IndexerPrivacy.cfg` checks the source selected for Add, the trackerless private gate, and exact source reuse, and public-only sharing.
- `RequireTracker.cfg` reproduces refusing a result that has no tracker, although it has a .torrent link or comes from an indexer that omits privacy.
- `PublicFallback.cfg` reproduces the loss of privacy when a private row is discarded and its public duplicate can open Add.
- `HashCache.cfg` reproduces Add claiming a prior public read after a tracked private row wins.
- `EarlyCancelReply.cfg` reproduces starting a replacement after a cancellation reply but before the old lookup settles.
- `StalePreview.cfg` reproduces admitting a public link from a preview prepared before a trackerless private result arrived.
- `DropHiddenPrivate.cfg` reproduces losing a hidden zero-seed private marker when a challenged source later produces a public duplicate.

The model abstracts URLs as distinct sources. Offline fixtures cover Torznab classification, tracker validation, batch and incremental duplicates, and both pending and completed cache entries. A resolution admitted before a private result arrives can already have contacted peers. A successful retry is retained for the active query when a slow original snapshot arrives. The original snapshot still supplies other providers' current results. Native metadata resolution and its DHT policy are outside this model.

The model can move from a public search to a mirror-backed search with a public lookup still pending. The old lookup may settle in the new scope, even after its cancellation replies. Its result is retired from reuse, including when the newer Add supplies identical magnet bytes.

The `allowListMirror` variant violates the public-source checks when a built-in provider's applied endpoint is outside the shipped list. The `reusePrevious` variant violates `RetiredLookupNotReused` when Add claims an exact match from the previous search.
