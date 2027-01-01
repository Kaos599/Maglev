---------------------------- MODULE SavedPieces ----------------------------
(* The pieces of one torrent, from the peer to the disk, and the saved list of pieces (the bitfield).            *)
(* Android may close Maglev at any moment, and the power may go at any moment. README.md maps actions to code.   *)
CONSTANTS
  Pieces,   \* example pieces
  DESIGN    \* "dataFirst" ships; the others were rejected

VARIABLES
  app,      \* "running" or "closed"
  cache,    \* pieces whose bytes can be read: in the page cache or on the disk
  disk,     \* pieces whose bytes are on the disk, so a power cut can't take them
  noted,    \* written pieces whose file waits for a sync; in memory
  have,     \* pieces that passed their check; in memory
  saving,   \* where a save is: "idle", "taken", "synced" or "failed"; in memory
  snap,     \* the pieces that save names; in memory
  lost,     \* a sync failed in this run; in memory
  saved     \* the list on the disk

vars == <<app, cache, disk, noted, have, saving, snap, lost, saved>>

TypeOK ==
  /\ app \in {"running", "closed"}
  /\ cache \subseteq Pieces /\ disk \subseteq Pieces /\ noted \subseteq Pieces
  /\ have \subseteq Pieces /\ snap \subseteq Pieces /\ saved \subseteq Pieces
  /\ saving \in {"idle", "taken", "synced", "failed"}
  /\ lost \in BOOLEAN

Init ==
  /\ app = "running" /\ saving = "idle" /\ lost = FALSE
  /\ cache = {} /\ disk = {} /\ noted = {} /\ have = {} /\ snap = {} /\ saved = {}

\* A peer sends the last block: the bytes are written, the file is noted, and the check passes.
PieceArrives(p) ==
  /\ app = "running" /\ p \notin have
  /\ cache' = cache \cup {p}
  /\ noted' = noted \cup {p}
  /\ have' = have \cup {p}
  /\ UNCHANGED <<app, disk, saving, snap, lost, saved>>

\* Android writes the page cache out on its own, in any order.
AndroidWritesBack(p) ==
  /\ p \in cache \ disk
  /\ disk' = disk \cup {p}
  /\ UNCHANGED <<app, cache, noted, have, saving, snap, lost, saved>>

SaveStarts ==
  /\ app = "running" /\ saving = "idle"
  /\ saving' = "taken"
  /\ snap' = have
  /\ UNCHANGED <<app, cache, disk, noted, have, lost, saved>>

FilesSynced ==
  /\ saving = "taken" /\ ~lost
  /\ saving' = "synced"
  /\ disk' = IF DESIGN = "noSync" THEN disk ELSE disk \cup noted
  /\ noted' = {}
  /\ UNCHANGED <<app, cache, have, snap, lost, saved>>

\* The system drops the bytes it could not write, and counts the file as clean from then on.
SyncFails ==
  /\ saving = "taken"
  /\ saving' = "failed"
  /\ noted' = {}
  /\ lost' = (DESIGN # "syncAgain")
  /\ UNCHANGED <<app, cache, disk, have, snap, saved>>

ListWritten ==
  /\ saving \in {"synced", "failed"}
  /\ saving' = "idle"
  /\ saved' = IF saving = "failed" THEN snap \cap saved
              ELSE IF DESIGN = "snapshotLast" THEN have
              ELSE snap
  /\ snap' = {}
  /\ UNCHANGED <<app, cache, disk, noted, have, lost>>

Forgets ==
  /\ app' = "closed" /\ saving' = "idle" /\ lost' = FALSE
  /\ noted' = {} /\ have' = {} /\ snap' = {}

AndroidKillsMaglev ==
  /\ app = "running"
  /\ Forgets
  /\ UNCHANGED <<cache, disk, saved>>

ThePowerGoes ==
  /\ Forgets
  /\ cache' = disk
  /\ UNCHANGED <<disk, saved>>

\* The quick check finds the pieces the list names.
MaglevOpens ==
  /\ app = "closed"
  /\ app' = "running"
  /\ have' = saved
  /\ UNCHANGED <<cache, disk, noted, saving, snap, lost, saved>>

\* The full check reads every piece, from the page cache where it can, and saves a new list.
MaglevOpensAndChecksAll ==
  /\ app = "closed"
  /\ app' = "running"
  /\ have' = cache
  /\ saved' = cache
  /\ disk' = IF DESIGN = "checkUnsynced" THEN disk ELSE disk \cup cache
  /\ UNCHANGED <<cache, noted, saving, snap, lost>>

Next ==
  \/ \E p \in Pieces : PieceArrives(p) \/ AndroidWritesBack(p)
  \/ SaveStarts \/ FilesSynced \/ SyncFails \/ ListWritten
  \/ AndroidKillsMaglev \/ ThePowerGoes \/ MaglevOpens \/ MaglevOpensAndChecksAll

Spec == Init /\ [][Next]_vars

\* The saved list never names a piece whose bytes a power cut could still take.
SavedIsOnDisk == saved \subseteq disk
=============================================================================
