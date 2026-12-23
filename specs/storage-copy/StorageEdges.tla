--------------------------- MODULE StorageEdges ---------------------------
EXTENDS Naturals
CONSTANT Design
Keys == {"d:x", "t:x"}
VARIABLES step, roomy, receipt, writes, marker, owed, removed, saved
vars == <<step, roomy, receipt, writes, marker, owed, removed, saved>>
Init == /\ step = "start" /\ roomy = FALSE /\ receipt = TRUE /\ writes = FALSE
        /\ marker = TRUE /\ owed = FALSE /\ removed = {} /\ saved = {}
ChangeDefault == /\ step = "start" /\ step' = "restart"
                 /\ marker' = (Design # "clear")
                 /\ UNCHANGED <<roomy, receipt, writes, owed, removed, saved>>
Restart == /\ step = "restart" /\ step' = "ready" /\ owed' = ~marker
           /\ UNCHANGED <<roomy, receipt, writes, marker, removed, saved>>
Propose == /\ step = "ready" /\ step' \in {"default","legacy","pending"} /\ receipt' = FALSE
           /\ UNCHANGED <<roomy, writes, marker, owed, removed, saved>>
Apply == /\ step \in {"default","legacy","pending"}
         /\ writes' = (roomy \/ Design = "live" \/ Design = step)
         /\ receipt' = ~writes' /\ step' = IF writes' THEN "done" ELSE "blocked"
         /\ UNCHANGED <<roomy, marker, owed, removed, saved>>
Free == /\ step = "blocked" /\ roomy' = TRUE /\ step' = "ready"
        /\ UNCHANGED <<receipt, writes, marker, owed, removed, saved>>
Collect == /\ step = "start" /\ step' = "collected"
           /\ UNCHANGED <<roomy, receipt, writes, marker, owed, removed, saved>>
Remove(k) == /\ step \in {"collected","registered"} /\ k \notin removed
             /\ removed' = removed \cup {k} /\ saved' = saved \ {k}
             /\ UNCHANGED <<step, roomy, receipt, writes, marker, owed>>
Register == /\ step = "collected" /\ step' = "registered"
            /\ saved' = IF Design = "late" THEN Keys ELSE Keys \ removed
            /\ UNCHANGED <<roomy, receipt, writes, marker, owed, removed>>
Fresh == /\ step = "registered" /\ step' = "fresh"
         /\ saved' = Keys /\ removed' = {}
         /\ UNCHANGED <<roomy, receipt, writes, marker, owed>>
DropLarge == /\ step = "restart" /\ step' = "smaller"
             /\ marker' = (Design = "sticky")
             /\ UNCHANGED <<roomy, receipt, writes, owed, removed, saved>>
\* Removal holds the poll lock until the native selection and notice agree.
BeginDrop == /\ step = "start" /\ step' = "dropping"
             /\ removed' = {"t:x"}
             /\ UNCHANGED <<roomy, receipt, writes, marker, owed, saved>>
PollDuringDrop == /\ step = "dropping" /\ Design = "race" /\ step' = "registered"
                  /\ saved' = Keys
                  /\ UNCHANGED <<roomy, receipt, writes, marker, owed, removed>>
EndDrop == /\ step = "dropping" /\ step' = "registered"
           /\ saved' = Keys \ removed
           /\ UNCHANGED <<roomy, receipt, writes, marker, owed, removed>>
Recheck == /\ step = "start" /\ step' \in {"resume","retry"}
           /\ UNCHANGED <<roomy, receipt, writes, marker, owed, removed, saved>>
Resume == /\ step \in {"resume","retry"} /\ step' = "done"
          /\ writes' = (roomy \/ Design = "cached")
          /\ UNCHANGED <<roomy, receipt, marker, owed, removed, saved>>
Select == /\ step = "restart" /\ step' \in {"priority","indices"}
          /\ UNCHANGED <<roomy, receipt, writes, marker, owed, removed, saved>>
Commit == /\ step \in {"priority","indices"} /\ step' \in {"smaller","unchanged"}
          /\ marker' = (step' = "unchanged" \/ Design = "skip")
          /\ UNCHANGED <<roomy, receipt, writes, owed, removed, saved>>
Stopped == /\ step = "start" /\ step' = "stopped"
           /\ UNCHANGED <<roomy, receipt, writes, marker, owed, removed, saved>>
Recover == /\ step = "stopped" /\ step' = IF Design = "internal" THEN "lost" ELSE "resume"
           /\ UNCHANGED <<roomy, receipt, writes, marker, owed, removed, saved>>
FailedStat == /\ step = "start" /\ step' \in {"card","other"}
              /\ roomy' = (step' = "other")
              /\ UNCHANGED <<receipt, writes, marker, owed, removed, saved>>
Admit == /\ step \in {"card","other"} /\ step' = "tested"
         /\ writes' = (Design = "retain" \/ (roomy /\ Design # "global"))
         /\ UNCHANGED <<roomy, receipt, marker, owed, removed, saved>>
Next == Stopped \/ Recover \/ FailedStat \/ Admit \/ Recheck \/ Resume \/ Select \/ Commit \/ DropLarge \/ BeginDrop \/ PollDuringDrop \/ EndDrop \/ ChangeDefault \/ Restart \/ Propose \/ Apply \/ Free \/ Collect \/
        (\E k \in Keys : Remove(k)) \/ Register \/ Fresh \/
        (step \in {"done","fresh","smaller","unchanged","lost","tested"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
Recovery == step # "lost"
Independent == (step = "tested" /\ roomy) => writes
Capacity == (writes => roomy) /\ (step = "blocked" => receipt)
Refusal == ~owed /\ (step = "smaller" => ~marker) /\ (step = "unchanged" => marker)
Current == (step \in {"registered","fresh"} => saved = Keys \ removed)
Settles == <>(step \in {"done","fresh","smaller","unchanged","lost","tested"})
=============================================================================
