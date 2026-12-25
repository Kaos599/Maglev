------------------------ MODULE BeforePublish ------------------------
\* A pass in engine/tick.rs saw no handle. Both age thresholds are due.
\* engine/add.rs may have claimed a file or finished resolving a magnet.
CONSTANT Design
VARIABLES source, phase, row, scanned, retry
vars == <<source, phase, row, scanned, retry>>

Init == /\ source \in {"file", "magnet"}
        /\ phase = IF source = "file" THEN "queued" ELSE "lookup"
        /\ row = "first"
        /\ scanned = FALSE
        /\ retry = FALSE

Resolve == /\ phase = "lookup"
           /\ phase' = "queued"
           /\ UNCHANGED <<source, row, scanned, retry>>

Publish == /\ phase = "queued"
           /\ phase' = "saving"
           /\ UNCHANGED <<source, row, scanned, retry>>

Expire == /\ ~scanned
          /\ scanned' = TRUE
          /\ phase' = CASE phase = "lookup" -> "timedOut"
                          [] source = "magnet" /\ phase = "saving" /\ Design = "abort" -> "aborted"
                          [] OTHER -> phase
          /\ row' = IF source = "file" /\ phase \in {"queued", "saving", "saved"}
                       /\ Design = "sweep" THEN "none" ELSE row
          /\ UNCHANGED <<source, retry>>

Retry == /\ row = "none" /\ ~retry
         /\ row' = "second"
         /\ retry' = TRUE
         /\ UNCHANGED <<source, phase, scanned>>

Finish == /\ phase = "saving"
          /\ phase' \in {"saved", "failed"}
          /\ row' = IF phase' = "failed" /\ source = "file" THEN "none" ELSE row
          /\ UNCHANGED <<source, scanned, retry>>

Next == Resolve \/ Publish \/ Expire \/ Retry \/ Finish \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Expire) /\ WF_vars(Publish) /\ WF_vars(Finish)
NoLateAbort == phase # "aborted"
OwnerProtected == phase \in {"queued", "saving", "saved"} => row = "first"
RetrySurvives == retry => row = "second"
Progress == <>(phase \in {"saved", "failed", "timedOut"})
=======================================================================
