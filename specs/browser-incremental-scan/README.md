# Incremental main-page scans

A document always starts with a full scan. Plain link edits (including their download hints) and insertions can share a smaller pass. The model tracks the queued nodes (dirty) separately from what changed (pending). The limit is two in the model so three links suffice to exercise overflow. The scanner allows 64. Existing item, script and report limits apply to both paths.

| Action | Code in PageScan.kt | Effect |
| --- | --- | --- |
| Link | changes | Collect a plain anchor once. Overflow promotes the batch to a full scan. |
| Invalidate | schedule | Forget the node list on uncertainty, media changes, removals or resize. Frame reconciliation always needs a full scan. |
| Flush | scan | Consume the batch at the timer or discard it in favor of an immediate full refresh. |

FullDominates prevents a queued full pass becoming partial. AllChangesCovered checks that the batch contains every changed link unless the whole document will run. The node test checks the actual injected script, order, caps and fallbacks.

Run `node scripts/check-models.js specs/browser-incremental-scan` and `node scripts/test-incremental-scan.js`.
