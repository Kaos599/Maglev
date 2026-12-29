---- MODULE SourceDurability ----
EXTENDS Naturals
CONSTANT Optimistic
VARIABLES disk, live, phase, offered, saved, credit, legacy, mode
vars == <<disk, live, phase, offered, saved, credit, legacy, mode>>

Init == /\ disk = 1 /\ live = disk /\ phase = "idle"
        /\ offered = disk /\ saved = FALSE /\ credit = FALSE /\ legacy = FALSE /\ mode = "manual"

Start == /\ phase \in {"idle", "failed", "success"}
         /\ offered' \in disk..2
         /\ mode' \in {"auto", "manual", "combined"}
         /\ phase' = "checking"
         /\ saved' = FALSE /\ credit' = FALSE /\ legacy' = FALSE
         /\ UNCHANGED <<disk, live>>

CanSave == /\ phase = "checking"
           /\ disk' = offered /\ live' = offered
           /\ saved' = TRUE /\ credit' = TRUE /\ phase' = "success"
           /\ legacy' = (mode = "combined")
           /\ UNCHANGED <<offered, mode>>

CannotSave == /\ phase = "checking"
              /\ IF Optimistic
                 THEN /\ live' = offered /\ credit' = TRUE /\ phase' = "success"
                      /\ legacy' = (mode = "combined")
                 ELSE /\ UNCHANGED live /\ credit' = FALSE /\ phase' = "failed"
                      /\ legacy' = FALSE
              /\ UNCHANGED <<disk, offered, saved, mode>>

Restart == /\ phase \in {"failed", "success"}
           /\ live' = disk /\ phase' = "idle"
           /\ UNCHANGED <<disk, offered, credit, legacy, saved, mode>>

Complete == CanSave \/ CannotSave
Next == Start \/ Complete \/ Restart
Spec == Init /\ [][Next]_vars
FairSpec == Spec /\ WF_vars(Complete)
CheckFinishes == (phase = "checking") ~> (phase # "checking")

SuccessIsDurable == credit => saved /\ disk = offered
PublishedIsDurable == live = disk
FailedDoesNotStamp == phase = "failed" => ~legacy /\ ~credit
====
