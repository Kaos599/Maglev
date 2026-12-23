# Publishing a Recheck

Recheck detaches its live handle while the saved row keeps the torrent's ID,
folder and file selection. A failed or cancelled replacement leaves that
row available for Retry. Pause all can see and pause the checking row.
A tick writes only to the handle that still owns the row. The model exercises
the ownership check when the old and new rows have the same generation.
Pending adds reserve different IDs even before either is saved.

| Action | Where it happens |
| --- | --- |
| Detach, abandon, finish | `Session::detach_for_recheck`, JSON store, and `recheck_async` |
| Pause all | Rust list and pause, using the host's existing checking-row predicate |
| Apply tick | `update_tick_meta` checks ownership under the metadata lock |
| Reserve ID | `Session::add_torrent_internal` raises and advances its in-process counter |

`safe.cfg` checks all four invariants. The other configurations each reproduce
one ordering from the review.
