# Restore a direct link

| Action | Code |
| --- | --- |
| Add a fresh paused row or reject a duplicate | `MaglevEngine::add_download` and `Downloads::add` pass the duplicate back to restore without refreshing the existing row. The fresh row ID is the receipt. |
| Keep only the current restore's fresh receipts | `restoreBackup` rejects refreshed, missing, existing or repeated receipts. |
| Remove and add the same link | `Downloads::add` allocates a different identity for the new row. |
| Start a row | `startAdded` hands only accepted receipts to `resumeDownload`. A removed row's ID no longer resolves. |

The negative configurations let a duplicate refresh the existing row, accept a refreshed receipt, or reuse a removed row's ID.

`RestoreWrite` follows one new direct download and its notification record through a failed save, retry and restart. A failed save must leave both absent and return no receipt. After a successful save, the paused row and notification record must survive restart. The negative configurations return an early receipt, leave either record behind, or lose the notification record on restart.
