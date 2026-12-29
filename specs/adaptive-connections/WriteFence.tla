----------------------------- MODULE WriteFence -----------------------------
EXTENDS Naturals
\* One offloaded write and one inline write on distinct segments of one run.
\* Model a queued job even if its abort handle could have removed it.
CONSTANT Design
Jobs == {1, 2}
AsyncJob == 1
VARIABLES phase, closed, cancel, handed, disk, published, snapshot,
          synced, durable, retired, resumed
vars == <<phase, closed, cancel, handed, disk, published, snapshot,
          synced, durable, retired, resumed>>
Readers == {j \in Jobs : phase[j] \in {"checking","admitted","written"}}
Writers == {j \in Jobs : phase[j] \in {"admitted","written"}}

Init ==
  /\ phase = [j \in Jobs |-> "queued"]
  /\ closed = FALSE
  /\ cancel = FALSE
  /\ handed = FALSE
  /\ disk = {}
  /\ published = {}
  /\ snapshot = {}
  /\ synced = FALSE
  /\ durable = {}
  /\ retired = FALSE
  /\ resumed = FALSE

\* Admission checks are inside the read permit. Revoking the owner after a
\* check cannot prevent its write, so both kinds of drain must wait for it.
Worker(j) ==
  /\ CASE phase[j] = "queued" ->
            /\ phase' = [phase EXCEPT ![j] = "checking"]
            /\ UNCHANGED <<disk, published>>
       [] phase[j] = "checking" ->
            /\ LET denied == (closed /\ Design # "noCloseCheck")
                          \/ (j = AsyncJob /\ cancel /\ Design # "noCancelCheck")
               IN phase' = [phase EXCEPT ![j] = IF denied THEN "done" ELSE "admitted"]
            /\ UNCHANGED <<disk, published>>
       [] phase[j] = "admitted" ->
            /\ disk' = disk \cup {j}
            /\ phase' = [phase EXCEPT ![j] = IF j = AsyncJob THEN "written" ELSE "deferred"]
            /\ UNCHANGED published
       [] phase[j] \in {"written","deferred"} ->
            /\ published' = published \cup {j}
            /\ phase' = [phase EXCEPT ![j] = "done"]
            /\ UNCHANGED disk
       [] OTHER -> FALSE
  /\ UNCHANGED <<closed, cancel, handed, snapshot, synced, durable, retired, resumed>>

Cancel ==
  /\ ~cancel /\ ~closed /\ phase[AsyncJob] # "done"
  /\ cancel' = TRUE
  /\ UNCHANGED <<phase, closed, handed, disk, published, snapshot, synced, durable, retired, resumed>>

\* PendingWrite::drop returns before the segment can be given to another worker.
HandBack ==
  /\ cancel /\ ~handed /\ ~closed
  /\ Readers = {} \/ Design = "noCancelDrain"
  /\ handed' = TRUE
  /\ UNCHANGED <<phase, closed, cancel, disk, published, snapshot, synced, durable, retired, resumed>>

\* The stop snapshot may omit a write in progress. The list lock protects
\* close and snapshot from other list operations, but is released before drain.
Stop ==
  /\ ~closed
  /\ closed' = TRUE
  /\ snapshot' = published
  /\ UNCHANGED <<phase, cancel, handed, disk, published, synced, durable, retired, resumed>>

SaveStop ==
  /\ closed /\ ~synced
  /\ Readers = {} \/ Design = "noStopDrain"
  /\ synced' = TRUE
  /\ durable' = disk
  /\ UNCHANGED <<phase, closed, cancel, handed, disk, published, snapshot, retired, resumed>>

Retire ==
  /\ closed /\ ~retired /\ Readers = {}
  /\ retired' = TRUE
  /\ UNCHANGED <<phase, closed, cancel, handed, disk, published, snapshot, synced, durable, resumed>>

Restart ==
  /\ retired /\ synced /\ ~resumed
  /\ resumed' = TRUE
  /\ UNCHANGED <<phase, closed, cancel, handed, disk, published, snapshot, synced, durable, retired>>

Next == (\E j \in Jobs : Worker(j)) \/ Cancel \/ HandBack \/ Stop \/ SaveStop \/ Retire \/ Restart
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
SafeCheckpoint == snapshot \subseteq published /\ published \subseteq disk
                  /\ (synced => snapshot \subseteq durable /\ durable = disk)
NoOldWriter == (synced \/ retired \/ resumed) => Writers = {}
NoReusedWriter == handed => AsyncJob \notin Writers
EventuallyRestarts == <>resumed
=============================================================================
