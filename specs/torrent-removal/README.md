# Removing a torrent

Remove and Recheck can act on the same hash. Recheck temporarily detaches its handle while it saves the session change and adds it back. Pending metadata work and the file gate can also outlive an earlier look at the torrent.

- Recheck owns the hash while it swaps handles and updates the row. Remove can retry once that swap completes.
- Remove cancels the registered task and holds the hash through sidecar cleanup. Delayed work for that row cannot register while Remove owns it.
- A file-gate verdict can update the row only while its original handle still owns it.

```mermaid
stateDiagram-v2
    Present --> Rechecking: Recheck reserves and detaches
    Rechecking --> Present: Replacement published
    Present --> Removing: Remove reserves and cancels lookup
    Removing --> Removed: Session and sidecars cleaned
    Removed --> Present: Fresh add
```

| Model action | Engine path |
| --- | --- |
| RecheckDetaches, RecheckReadds | `control.rs` `recheck_async` |
| RemoveReserves, RemoveFinishes | `control.rs` `delete` |
| FreshAdd | `add.rs` `claim_fresh` and installation |
| PendingRegisters | `add.rs` `spawn_pending` |
| GateChecks, GatePublishes | `gate.rs` `run_gates` and verdict publication |

The race model checks one hash and two handle identities. The rejected variants allow Recheck without a reservation, allow a pending task to register through removal, or publish a verdict based on an earlier ownership check.

## Saved session

A failed JSON commit leaves the handle, saved row, and payload available for retry. Cancellation while waiting for publication or the JSON lock also preserves them. Once deletion begins its synchronous JSON commit, the caller gets the commit result. Success removes the handle and attempts file cleanup before polling can yield again.

| Model action | Engine path |
| --- | --- |
| Start | `session.rs` `Session::delete` waits for membership changes and the persistence lock |
| StoreFails | `session_persistence/json.rs` restores the row in memory and returns the flush error |
| StoreCommits | JSON rename, then handle detachment and cleanup |
| CallerCancels | The caller drops the delete future at an asynchronous wait before the commit |

The durability model covers cancellation and JSON commit errors. A process killed after the rename can leave sidecars or payload files behind. File cleanup failures and storage power loss have separate failure paths.

Run the model with `node scripts/check-models.js specs/torrent-removal`.
