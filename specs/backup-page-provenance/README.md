# Backup page provenance

Only an address supplied whole at add can retain proof for backup. A legacy record can spell the same page as a new record whose address was saved whole. A refresh can also reuse an address read from a legacy record.

| Action | Code |
|---|---|
| Add | `driver/actions.rs` validates the supplied page before recording proof. |
| LoadLegacy | `driver/record.rs` defaults absent proof to false. |
| SaveAndLoad | `driver.rs` clears proof if persistence removes or changes the page. |
| Refresh | `driver.rs` and `driver/stream_run.rs` preserve proof only for the same page. |

The model covers page identity across refresh and restart. Snapshot access also checks the download is public, and backup checks its own privacy rules before writing the page.
