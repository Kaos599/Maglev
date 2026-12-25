---------------------------- MODULE SidecarFlush ----------------------------
(* The resume file (sidecar) of a link download, written next to the download
   in the user's folder. It says how many bytes of the part file are done, and
   a resume never fetches those again. So it must never claim a byte that is
   only in the phone's memory: a power cut loses that byte, and the finished
   file has a hole nobody looks for.

   A running transfer writes the sidecar every 2 s: it syncs the part file,
   stages the sidecar in a temp file and renames it into place. Only the rename
   runs under the download list's lock, and only when nothing has written or
   deleted the sidecar since the write took its ticket. A pause, a rule, a full
   disk and Shut down stop the transfer under the lock and note where it stood;
   the sync and the sidecar for that place come after, with the list unlocked,
   and land only while the note is still the same. A resumed transfer lands the
   note first. When the phone changes from one network to another the transfer
   starts again at once, and it notes its place and lands it the same way.
   Android may close Maglev, and the power may go, at any step.

   Once every byte is in, the transfer syncs the part file one last time and
   gives it its final name. A failed sync is told only once: Android drops the
   bytes it couldn't write, and the next sync reports none of it. So after one
   failed sync no later one is believed: the transfer stops, and the next one
   goes on from what the sidecar claims and fetches the rest again.

   One download is enough: the writes of two downloads never touch the same
   file. Each action is one stretch of code under the download list's lock, or
   one stretch with no lock held; the README maps each to its code. *)

EXTENDS Naturals

CONSTANTS
  MaxBytes,   \* bounds the bytes the transfer writes, so TLC finishes
  MaxEpoch,   \* bounds the steps you take between two starts of Maglev
  DESIGN      \* "fixed" (SidecarFlush.cfg), "pauseNoSync" (PauseNoSync.cfg, PowerCutHole.cfg), "shutdownNoBump"
              \* (ShutdownNoBump.cfg), "noStartSweep" (NoStartSweep.cfg), "syncErrorDropped" (SyncErrorDropped.cfg),
              \* "finishUnsynced" (FinishUnsynced.cfg), "syncAgain" (SyncAgain.cfg, FinishSyncAgain.cfg), "switchNoSave"
              \* (SwitchNoSave.cfg) or "noteClearedFirst" (NoteClearedFirst.cfg)

VARIABLES
  engine,     \* "up", "shutDown" (Shut down ran, the process lives on a moment) or "dead" (Maglev is closed)
  listed,     \* the download is in the list
  st,         \* "running", "paused" (you, a rule, a full disk or a failed sync stopped it) or "finished"
  task,       \* the transfer task runs: it writes bytes and takes new tickets
  epoch,      \* Live::side_epoch: bumped by every step you take and every other sidecar write under the lock; memory only
  written,    \* bytes of the part file written so far, as the download counts them (rec.held)
  synced,     \* bytes of the part file that are on storage: a power cut keeps these and no more
  lost,       \* a failed sync dropped bytes past `synced`: the storage reports later syncs as fine, and they are still gone
  failed,     \* Live::sync_error: a sync failed since the transfer last started from the sidecar; memory only
  saved,      \* the bytes the sidecar in place claims; 0 = no sidecar, or one that claims nothing
  lastEvent,  \* the bytes the newest sidecar of a pause, a new link or Shut down claimed when it was put in place
  removed,    \* the download was removed
  wpc,        \* the periodic write: "idle", "ticketed" (ticket taken) or "staged" (part synced, temp file flushed); "whole"
              \* once every byte is in and the last sync is over; "opening" while a transfer that starts has not opened its
              \* part yet (Live::opening)
  wticket,    \* the epoch the periodic write read with its ticket
  wsnap,      \* the bytes the periodic write claims
  stop,       \* Live::stopped: where a pause or Shut down stopped the transfer, not in the sidecar yet; NoStop = none
  switched,   \* bytes the part file held when the network changed, until the transfer runs again; 0 = none, or the place
              \* was given up because a sync failed
  landing,    \* the stops whose part is synced and whose sidecar is staged, waiting for the lock
  youngTemps, \* a kill left temp files in the folder, younger than the sweep's minimum age
  oldTemps,   \* a kill left temp files in the folder, older than the sweep's minimum age
  justSwept   \* the start's sweep has just run (and nothing else since)

vars == <<engine, listed, st, task, epoch, written, synced, lost, failed, saved, lastEvent, removed, wpc, wticket, wsnap,
          stop, switched, landing, youngTemps, oldTemps, justSwept>>

Min(a, b) == IF a < b THEN a ELSE b
Bytes == 0..MaxBytes
Stops == [token : 0..MaxEpoch, bytes : Bytes]
NoStop == [token |-> 0, bytes |-> 0]  \* a real stop's token is the epoch after a bump, so it is never 0

TypeOK ==
  /\ engine \in {"up", "shutDown", "dead"}
  /\ listed \in BOOLEAN
  /\ st \in {"running", "paused", "finished"}
  /\ task \in BOOLEAN
  /\ epoch \in 0..MaxEpoch
  /\ written \in Bytes
  /\ synced \in Bytes
  /\ lost \in BOOLEAN
  /\ failed \in BOOLEAN
  /\ saved \in Bytes
  /\ lastEvent \in Bytes
  /\ removed \in BOOLEAN
  /\ wpc \in {"idle", "ticketed", "staged", "whole", "opening"}
  /\ wticket \in 0..MaxEpoch
  /\ wsnap \in Bytes
  /\ stop \in Stops
  /\ switched \in Bytes
  /\ landing \subseteq Stops
  /\ youngTemps \in BOOLEAN
  /\ oldTemps \in BOOLEAN
  /\ justSwept \in BOOLEAN

Init ==
  /\ engine = "up"
  /\ listed = TRUE
  /\ st = "running"
  /\ task = TRUE
  /\ epoch = 0
  /\ written = 0
  /\ synced = 0
  /\ lost = FALSE
  /\ failed = FALSE
  /\ saved = 0
  /\ lastEvent = 0
  /\ removed = FALSE
  /\ wpc = "idle"
  /\ wticket = 0
  /\ wsnap = 0
  /\ stop = NoStop
  /\ switched = 0
  /\ landing = {}
  /\ youngTemps = FALSE
  /\ oldTemps = FALSE
  /\ justSwept = FALSE

Writer == <<wpc, wticket, wsnap>>
Temps == <<youngTemps, oldTemps>>
Fault == <<lost, failed>>

\* What is on storage after a sync that reports no error.
SyncedNow == IF lost THEN synced ELSE written

\* A sync fails: the bytes it couldn't write are gone from the phone's memory too. "syncAgain" and "finishUnsynced" keep
\* no note of it.
SyncFails ==
  /\ lost' = (lost \/ written > synced)
  /\ failed' = (failed \/ DESIGN \notin {"syncAgain", "finishUnsynced"})

\* Every step under the lock bumps the count, which drops a periodic write staged before it.
Bump == epoch < MaxEpoch /\ epoch' = epoch + 1

\* The transfer stops here: the place is noted under the lock, its sync and its sidecar follow with the list unlocked.
\* In "pauseNoSync" the sidecar is written at once, under the lock, and nothing syncs the part file.
StopsHere(token) ==
  IF DESIGN = "pauseNoSync"
    THEN /\ saved' = written
         /\ lastEvent' = written
         /\ UNCHANGED stop
    ELSE /\ stop' = [token |-> token, bytes |-> written]
         /\ UNCHANGED <<saved, lastEvent>>

\* The count goes back to what the sidecar claims, so whatever a failed sync lost is fetched again.
BackToSidecar == written' = saved /\ synced' = Min(synced, saved) /\ lost' = FALSE

\* ---- the transfer ----

\* Bytes reach the part file. They are in the phone's memory until a sync.
TransferWritesBytes ==
  /\ engine = "up" /\ listed /\ task /\ wpc # "opening" /\ written < MaxBytes
  /\ written' = written + 1
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, st, task, epoch, synced, saved, lastEvent, removed, Writer, stop, switched, landing, Temps, Fault>>

\* Under the lock: read the count (side_ticket).
TransferTakesTicket ==
  /\ engine = "up" /\ listed /\ task /\ wpc = "idle"
  /\ wpc' = "ticketed"
  /\ wticket' = epoch
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, st, task, epoch, written, synced, saved, lastEvent, removed, wsnap, stop, switched, landing, Temps, Fault>>

\* No lock: snapshot the positions, sync the part file, write the sidecar to a temp file and flush it (Sidecar::stage).
\* The aborted task of a pause or Shut down still finishes this stretch: it runs inside block_in_place, which an abort
\* does not stop.
TransferStagesWrite ==
  /\ engine # "dead" /\ wpc = "ticketed" /\ ~failed
  /\ wsnap' = written
  /\ synced' = SyncedNow
  /\ wpc' = "staged"
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, st, task, epoch, written, saved, lastEvent, removed, wticket, stop, switched, landing, Temps, Fault>>

\* No lock: the part file could not be synced, or a sync before this one failed, so nothing is staged and the sidecar in
\* place stays. In "syncErrorDropped" the error is dropped and the write goes on as if the bytes were on storage.
TransferSyncFails ==
  /\ engine # "dead" /\ wpc = "ticketed"
  /\ IF DESIGN = "syncErrorDropped"
       THEN wpc' = "staged" /\ wsnap' = written
       ELSE wpc' = "idle" /\ UNCHANGED wsnap
  /\ SyncFails
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, st, task, epoch, written, synced, saved, lastEvent, removed, wticket, stop, switched, landing, Temps>>

\* Under the lock: rename the temp file into place only when the download is listed and the count is the ticket's;
\* otherwise delete the temp file (save_side, Staged::commit / Drop).
TransferCommitsWrite ==
  /\ engine # "dead" /\ wpc = "staged"
  /\ saved' = IF listed /\ epoch = wticket THEN wsnap ELSE saved
  /\ wpc' = "idle"
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, st, task, epoch, written, synced, lastEvent, removed, wticket, wsnap, stop, switched, landing, Temps, Fault>>

\* The transfer of a resumed download, or of one that ran when Maglev closed, goes on from what the sidecar claims. It
\* first waits for the task before it (Live::turn) and lands the stop that task left, if one is still open. Under
\* the lock the count goes back to that place (claim_part). In "noteClearedFirst" the note of a failed sync goes first.
TransferStarts ==
  /\ engine = "up" /\ listed /\ st = "running" /\ ~task /\ wpc = "idle" /\ stop = NoStop
  /\ task' = TRUE
  /\ wpc' = "opening"
  /\ IF DESIGN = "noteClearedFirst"
       THEN failed' = FALSE /\ UNCHANGED <<written, synced, lost>>
       ELSE BackToSidecar /\ UNCHANGED failed
  /\ switched' = 0
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, st, epoch, saved, lastEvent, removed, wticket, wsnap, stop, landing, Temps>>

\* No list lock: only then is the note of a failed sync forgotten (trust_syncs), and the transfer opens its part. A pause
\* in between leaves no place to note, and doesn't stop this step.
TransferOpens ==
  /\ engine # "dead" /\ wpc = "opening"
  /\ wpc' = "idle"
  /\ IF DESIGN = "noteClearedFirst"
       THEN BackToSidecar /\ UNCHANGED failed
       ELSE failed' = FALSE /\ UNCHANGED <<written, synced, lost>>
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, st, task, epoch, saved, lastEvent, removed, wticket, wsnap, stop, switched, landing, Temps>>

\* No lock: every byte is in, and the last sync puts them on storage. The sidecar that then claims the whole file is a
\* periodic write like any other (TransferTakesTicket and on).
TransferSyncsWholeFile ==
  /\ engine = "up" /\ listed /\ task /\ wpc = "idle" /\ written = MaxBytes /\ ~failed
  /\ synced' = SyncedNow
  /\ wpc' = "whole"
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, st, task, epoch, written, saved, lastEvent, removed, wticket, wsnap, stop, switched, landing, Temps, Fault>>

\* No lock: the last sync fails, or one before it did. In "finishUnsynced" the file is finished all the same.
WholeFileSyncFails ==
  /\ engine = "up" /\ listed /\ task /\ wpc = "idle" /\ written = MaxBytes
  /\ wpc' = IF DESIGN = "finishUnsynced" THEN "whole" ELSE "idle"
  /\ SyncFails
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, st, task, epoch, written, synced, saved, lastEvent, removed, wticket, wsnap, stop, switched, landing, Temps>>

\* Under the lock: the part file gets its final name and the sidecar goes, with a stop that a pause and a resume left on
\* its way during the last sync, or a change of network then. A download you paused or removed meanwhile stays as it is.
TransferFinishes ==
  /\ engine # "dead" /\ wpc = "whole"
  /\ wpc' = "idle"
  /\ IF listed /\ st = "running"
       THEN /\ Bump
            /\ st' = "finished"
            /\ task' = FALSE
            /\ saved' = 0
            /\ lastEvent' = 0
            /\ stop' = NoStop
            /\ switched' = 0
            /\ lost' = FALSE
       ELSE UNCHANGED <<epoch, st, task, saved, lastEvent, stop, switched, lost>>
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, written, synced, failed, removed, wticket, wsnap, landing, Temps>>

\* Under the lock: a sync failed, so the transfer stops with the storage's error and waits for you, or, on a full disk,
\* for room. A full disk notes the place like any stop, and the sync for that note is refused.
TransferFails ==
  /\ engine = "up" /\ listed /\ task /\ failed /\ wpc = "idle"
  /\ Bump
  /\ st' = "paused"
  /\ task' = FALSE
  /\ stop' \in {NoStop, [token |-> epoch + 1, bytes |-> written]}
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, written, synced, saved, lastEvent, removed, Writer, switched, landing, Temps, Fault>>

\* ---- the sidecar of a stop (save_stop), run by the pause itself, by Shut down, or by the resumed transfer ----

\* No lock: sync the part file, then stage the sidecar that claims the noted bytes.
MaglevSyncsStop ==
  /\ engine # "dead" /\ listed /\ stop # NoStop /\ stop \notin landing /\ ~failed
  /\ synced' = SyncedNow
  /\ landing' = landing \cup {stop}
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, st, task, epoch, written, saved, lastEvent, removed, Writer, stop, switched, Temps, Fault>>

\* Under the lock: rename it into place only while the download still has that very stop. The pause and the resumed
\* transfer may both have staged the same one, so a second try (again) can follow the first.
MaglevLandsStop ==
  /\ engine # "dead"
  /\ \E s \in landing, again \in BOOLEAN :
       /\ landing' = IF again /\ stop = s THEN landing ELSE landing \ {s}
       /\ IF listed /\ stop = s
            THEN /\ saved' = s.bytes
                 /\ lastEvent' = s.bytes
                 /\ stop' = NoStop
            ELSE UNCHANGED <<saved, lastEvent, stop>>
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, st, task, epoch, written, synced, removed, Writer, switched, Temps, Fault>>

\* The part file could not be synced, a sync before this one failed, or Shut down waited long enough: the stop is given up
\* and the sidecar in place, which claims fewer bytes, stays. While Maglev is up nothing else gives a stop up, however slow
\* the storage is.
MaglevGivesUpStop ==
  /\ engine # "dead" /\ stop # NoStop
  /\ stop' = NoStop
  /\ SyncFails \/ ((failed \/ engine = "shutDown") /\ UNCHANGED Fault)
  /\ switched' = 0
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, st, task, epoch, written, synced, saved, lastEvent, removed, Writer, landing, Temps>>

\* ---- what you do, each one step of the download machine under the lock ----

\* A rule (Wi-Fi only, offline, a schedule) and a full disk stop a download the same way.
YouPause ==
  /\ engine = "up" /\ listed /\ st = "running"
  /\ Bump
  /\ st' = "paused"
  /\ task' = FALSE
  /\ IF task /\ wpc # "opening" THEN StopsHere(epoch + 1) ELSE UNCHANGED <<saved, lastEvent, stop>>
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, written, synced, removed, Writer, switched, landing, Temps, Fault>>

\* The phone goes from one network to another, say from mobile data to Wi-Fi: the connections of the old one are dead, so
\* the transfer stops and starts again at once, with no pause. It notes its place like a pause does, and TransferStarts
\* waits for that to land, or for MaglevGivesUpStop when a sync has failed: then the transfer goes on from the older
\* sidecar. In "switchNoSave" it notes nothing. A transfer that hasn't opened its part has no place to note.
NetworkChanges ==
  /\ engine = "up" /\ listed /\ st = "running" /\ task
  /\ IF DESIGN = "switchNoSave" \/ wpc = "opening"
       THEN UNCHANGED <<epoch, saved, lastEvent, stop>>
       ELSE Bump /\ StopsHere(epoch + 1)
  /\ task' = FALSE
  /\ switched' = IF wpc = "opening" THEN 0 ELSE written
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, st, written, synced, removed, Writer, landing, Temps, Fault>>

\* The count moves, and a stop that has not landed stays: TransferStarts waits for it.
YouResume ==
  /\ engine = "up" /\ listed /\ st = "paused"
  /\ Bump
  /\ st' = "running"
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, task, written, synced, saved, lastEvent, removed, Writer, stop, switched, landing, Temps, Fault>>

\* A new link for a paused download records the bytes it vouched for in the same step. The part file is synced after
\* those bytes were read and before the lock; nothing writes to it while the download stays paused.
YouGiveNewLink ==
  /\ engine = "up" /\ listed /\ st = "paused" /\ ~failed
  /\ Bump
  /\ synced' = IF DESIGN = "pauseNoSync" THEN synced ELSE SyncedNow
  /\ saved' = written
  /\ lastEvent' = written
  /\ stop' = NoStop
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, st, task, written, removed, Writer, switched, landing, Temps, Fault>>

\* The same, when the part file could not be synced: the sidecar in place is written again for the new link and claims
\* what it did.
YouGiveNewLinkUnsynced ==
  /\ engine = "up" /\ listed /\ st = "paused"
  /\ Bump
  /\ stop' = NoStop
  /\ SyncFails
  /\ switched' = 0
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, st, task, written, synced, saved, lastEvent, removed, Writer, landing, Temps>>

YouRemove ==
  /\ engine = "up" /\ listed
  /\ Bump
  /\ listed' = FALSE
  /\ saved' = 0
  /\ removed' = TRUE
  /\ task' = FALSE
  /\ stop' = NoStop
  /\ switched' = 0
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, st, written, synced, lastEvent, Writer, landing, Temps, Fault>>

\* Shut down (the notification, or the engine stopping): a running download's task is aborted and its place noted, and
\* Shut down waits a few seconds for the sidecars. The state stays running on disk, so the next start queues it again.
YouShutDown ==
  /\ engine = "up"
  /\ engine' = "shutDown"
  /\ task' = FALSE
  /\ IF listed /\ task
       THEN /\ epoch < MaxEpoch
            /\ epoch' = IF DESIGN = "shutdownNoBump" THEN epoch ELSE epoch + 1
            /\ IF wpc = "opening" THEN UNCHANGED <<saved, lastEvent, stop>> ELSE StopsHere(epoch + 1)
       ELSE UNCHANGED <<epoch, saved, lastEvent, stop>>
  /\ justSwept' = FALSE
  /\ UNCHANGED <<listed, st, written, synced, removed, Writer, switched, landing, Temps, Fault>>

\* ---- Android, the battery and time ----

\* Maglev's memory is lost: the count, the stop and every write on its way. A staged temp file stays in the folder.
MemoryLost ==
  /\ engine' = "dead"
  /\ youngTemps' = (youngTemps \/ wpc = "staged" \/ landing # {})
  /\ wpc' = "idle"
  /\ wticket' = 0
  /\ wsnap' = 0
  /\ stop' = NoStop
  /\ landing' = {}
  /\ task' = FALSE
  /\ epoch' = 0
  /\ failed' = FALSE
  /\ switched' = 0
  /\ justSwept' = FALSE

\* The bytes written so far are Android's to keep: they are not lost with the process.
AndroidKillsMaglev ==
  /\ engine # "dead"
  /\ MemoryLost
  /\ UNCHANGED <<listed, st, written, synced, lost, saved, lastEvent, removed, oldTemps>>

\* The phone goes off with no warning, whether Maglev runs or not: the bytes no sync put on storage are gone.
PowerIsCut ==
  /\ MemoryLost
  /\ written' = Min(written, synced)
  /\ UNCHANGED <<listed, st, synced, lost, saved, lastEvent, removed, oldTemps>>

\* The engine starts: the sweep deletes the temp files old enough (sweep_sidecar_temps). How much a download holds is
\* read from its sidecar (restore); a running one's transfer starts again (TransferStarts).
MaglevStarts ==
  /\ engine = "dead"
  /\ engine' = "up"
  /\ oldTemps' = (DESIGN = "noStartSweep" /\ oldTemps)
  /\ justSwept' = TRUE
  /\ IF st = "finished"
       THEN UNCHANGED <<written, synced, lost>>
       ELSE BackToSidecar
  /\ UNCHANGED <<listed, st, task, epoch, failed, saved, lastEvent, removed, Writer, stop, switched, landing, youngTemps>>

MinutesPass ==
  /\ youngTemps
  /\ oldTemps' = TRUE
  /\ youngTemps' = FALSE
  /\ justSwept' = FALSE
  /\ UNCHANGED <<engine, listed, st, task, epoch, written, synced, saved, lastEvent, removed, Writer, stop, switched, landing, Fault>>

Next ==
  \/ TransferWritesBytes
  \/ TransferTakesTicket
  \/ TransferStagesWrite
  \/ TransferSyncFails
  \/ TransferCommitsWrite
  \/ TransferStarts
  \/ TransferOpens
  \/ TransferSyncsWholeFile
  \/ WholeFileSyncFails
  \/ TransferFinishes
  \/ TransferFails
  \/ MaglevSyncsStop
  \/ MaglevLandsStop
  \/ MaglevGivesUpStop
  \/ YouPause
  \/ NetworkChanges
  \/ YouResume
  \/ YouGiveNewLink
  \/ YouGiveNewLinkUnsynced
  \/ YouRemove
  \/ YouShutDown
  \/ AndroidKillsMaglev
  \/ PowerIsCut
  \/ MaglevStarts
  \/ MinutesPass

Spec == Init /\ [][Next]_vars

\* ---- rules ----

\* A saved position never covers bytes that are not on storage.
SavedIsOnStorage == saved <= synced

\* A saved position never covers bytes the part file doesn't hold, a power cut included: a resume leaves no hole.
NoHole == saved <= written

\* The sidecar in place never claims less than the newest one a pause, a new link or Shut down put there: it is never
\* undone by a write that started before it.
NoStaleSidecar == listed => saved >= lastEvent

\* A transfer that starts again because the network changed goes on from where it stood: no byte is fetched twice, unless
\* a sync failed. It starts once no stop is open, so the sidecar must hold the place by then.
SwitchKeepsBytes == (~task /\ stop = NoStop) => saved >= switched

\* A removed download's sidecar never comes back.
RemovedStaysGone == removed => saved = 0

\* A finished file is on storage, to the last byte.
FinishedIsOnStorage == st = "finished" => synced = MaxBytes

\* A finished file has no sidecar next to it, not even from a write that started before it finished.
FinishedLeavesNoRecord == st = "finished" => saved = 0

\* No temp file old enough to sweep survives the start's sweep.
NoTempSurvivesSweep == justSwept => ~oldTemps

=============================================================================
