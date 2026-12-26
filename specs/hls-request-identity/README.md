# HLS request identity

An admitted request retains its exact address for fetching. Its bounded identity is separate from the address; repeated exact requests are duplicates, while a narrow fairness group limits rotating variants without asserting they are the same stream. A page limit bounds total admissions and navigation clears the budget. The model intentionally rejects merging, rewriting, cross-page retention, and admitting a whole host budget to one group.

`Observe` maps to `StreamSniffGate.admit` followed by `FoundClassifier.item`; `Fetch` represents the consumer receiving `FoundItem.url`; `Navigate` maps to the browser clearing its page tracker and gate. The model treats addresses and keys as atoms: it does not prove hashing, grouping syntax, frame lifecycle, direct network paths, or a network fetch.

The companion `browser-find-videos/StreamIdentity` model checks the same distinction with a fixed sequence: separate reload requests use separate keys, repeated identical requests do not, and the group limit leaves a host slot for another stream. Neither model treats a shared path or volatile-field group as proof of media identity.

`SharedAdmission` covers one page with both direct request and sniff observations. It charges an exact request once, permits its later observation without another charge, clears the shared budget with the page, and never blocks the player's request. Its rejected variants bypass the budget, charge twice, or block playback. It abstracts host and group limits into the single page limit; their actual caps and grouping are tested separately.
