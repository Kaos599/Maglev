---- MODULE RepairTap ----
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, epoch, tapEpoch, requestEpoch, eligible, member, running
vars == <<phase, epoch, tapEpoch, requestEpoch, eligible, member, running>>

(* A deferred row cannot run until repair publishes its ticket. Eligible rows
   were active, while other rows keep their saved pause, queue or file hold. *)
Init ==
    /\ phase = "deferred" /\ epoch = 0 /\ tapEpoch = 0 /\ requestEpoch = 0
    /\ eligible \in BOOLEAN /\ member = FALSE /\ running = FALSE

PauseAll ==
    /\ phase # "published" /\ epoch < 2
    /\ epoch' = epoch + 1
    /\ UNCHANGED <<phase, tapEpoch, requestEpoch, eligible, member, running>>

TapRestore ==
    /\ phase = "deferred"
    /\ phase' = "queued" /\ tapEpoch' = epoch
    /\ UNCHANGED <<epoch, requestEpoch, eligible, member, running>>

Install ==
    /\ phase = "queued"
    /\ phase' = "installed"
    /\ requestEpoch' = IF Design = "sample-worker" THEN epoch ELSE tapEpoch
    /\ UNCHANGED <<epoch, tapEpoch, eligible, member, running>>

HostChecksPause ==
    /\ phase = "installed"
    /\ phase' = "finishing" /\ member' = (eligible /\ epoch > requestEpoch)
    /\ UNCHANGED <<epoch, tapEpoch, requestEpoch, eligible, running>>

NativeFinish ==
    /\ phase = "finishing"
    /\ LET newerPause == eligible /\ ~member /\ epoch > requestEpoch /\ Design # "skip-native-check"
       IN /\ phase' = IF newerPause THEN "pause-required" ELSE "published"
          /\ running' = eligible /\ ~member /\ ~newerPause
    /\ UNCHANGED <<epoch, tapEpoch, requestEpoch, eligible, member>>

SavePauseAndFinish ==
    /\ phase = "pause-required"
    /\ member' = TRUE /\ phase' = "finishing"
    /\ UNCHANGED <<epoch, tapEpoch, requestEpoch, eligible, running>>

Next == PauseAll \/ TapRestore \/ Install \/ HostChecksPause \/ NativeFinish \/ SavePauseAndFinish
Spec == Init /\ [][Next]_vars

PauseSurvivesRestore ==
    (phase = "published" /\ eligible /\ epoch > tapEpoch) => (member /\ ~running)

KeepsSavedIntent ==
    phase = "published" =>
        /\ (~eligible => (~running /\ ~member))
        /\ (eligible /\ epoch = tapEpoch => (running /\ ~member))
====
