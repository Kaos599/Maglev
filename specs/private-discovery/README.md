# Private discovery

The selected source is an explicitly private or semi-private search result, an unclassified result, or an ordinary public magnet.
The private result enters Add with the verified hash and the first validated tracker. An absent tracker is
already a rejection in the indexer privacy model. This model starts with an actionable result.

- Read represents both the activity counter in begin_resolve and the metadata reader in resolve_add.
  Neither may use public discovery for a restricted magnet. The public case assumes discovery is enabled.
- Persist and Restart represent the original source stored in PendingAdd and reparsed by the worker.
- Duplicate cannot attach a private tracker to an existing download.
- Finish requires a private info dictionary before a restricted result can leave the reader. A timeout cannot
  authorize public discovery.

Unclassified results also start tracker-only. Public metadata can enable ordinary peer discovery for these results.
Sharing and backups stay restricted for the original transfer.

Hold covers a verified file waiting for a folder. Cloud represents either a cache lookup or a remote add, including after restart.

Import rejects marked backup entries, including public duplicates for the same hash, before rebuilding magnets.
The eleven rejected configurations separately strip the marker during import, enable a counter lookup, enable discovery in the reader,
lose the restriction on restart, merge a private tracker, accept public metadata for an explicitly private source, lose the unknown marker, export a restricted source, lose privacy on hold, or send a new or restored job to a cloud service. TLC checks the policy.
The model does not simulate networking, stored bytes or peer handshakes. Verify those independently.
