# Private discovery

The selected source is an explicitly private or semi-private search result, a result from an indexer that omits privacy
(`unknown`), or an ordinary public magnet. The indexer privacy model already rejects a private result with neither a
tracker nor a .torrent link, so this model starts with a source that can open.

Two restrictions are kept apart. `trackerOnly` keeps a torrent away from DHT, peer exchange and local discovery.
`marked` keeps it away from sharing, backup and cloud services.

- Read represents both the activity counter in begin_resolve and the metadata reader in resolve_add. Neither may use
  public discovery for a private or semi-private result. An unknown or public one uses it, as any magnet does.
- Persist and Restart represent the original source stored in PendingAdd and reparsed by the worker.
- Duplicate cannot attach a restricted source's tracker to an existing download.
- Finish reads the torrent's own private flag. A private or semi-private result is added whether or not the flag is set,
  and stays tracker-only either way. For an unknown result the flag decides: set means the private rules, not set means an
  ordinary public torrent with neither restriction. A timeout cannot authorize public discovery.
- Hold covers a verified file waiting for a folder. Run starts or resumes the torrent. Reopen covers a restart, a recheck
  and a move, which each give the torrent a new session record.
- Cloud represents any request to a cloud service for the torrent: a cache lookup, a remote add, a choice of more files or a
  fresh link, including after restart. A saved job whose files are all here or on their way ends without one.
- Import rejects a backup entry only when its magnet still carries the marker. Maglev's own export omits restricted
  transfers and never writes that marker. A backup from an earlier version can therefore hold private torrents that
  nothing identifies. The model treats those as ordinary magnets, because the app does: they use public discovery until
  their metadata shows the private flag. This is a known gap, not something the model proves safe.

The rejected configurations: strip the marker during import, enable a counter lookup, enable discovery in the reader, lose
the restriction on restart, merge a private tracker, export a restricted source, lose privacy on hold, lose the unknown
marker, or send a new or restored job to a cloud service. Six cover what happens around the flag:

- `RefuseUnflagged.cfg`: a private or semi-private result whose torrent has no private flag is refused.
- `Downgrade.cfg`: the same torrent is added but gets public discovery.
- `HeldDiscovery.cfg` and `Reopen.cfg`: the same torrent loses its restriction at a folder choice, or at a restart, recheck or move.
- `RestrictUnknown.cfg`: an unknown result may use only its tracker before the metadata arrives.
- `KeepUnknown.cfg`: an unknown result that turns out public stays restricted.

TLC checks the policy. The model does not simulate networking, stored bytes or peer handshakes. Verify those independently.
