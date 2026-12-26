--------------------------- MODULE ReaderCheck ---------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES launchFailed, phase, ran, result, ticks, waiting, announced
vars == <<launchFailed, phase, ran, result, ticks, waiting, announced>>
Init == /\ launchFailed = FALSE /\ phase = "check" /\ ran = FALSE /\ result = "none"
        /\ ticks = 0 /\ waiting = TRUE /\ announced = "none"
\* The caller can be waiting for another updater, the network or a process.
Choose == /\ phase = "check" /\ phase' \in {"match","new","restore","failed"}
          /\ UNCHANGED <<launchFailed,ran,result,ticks,waiting,announced>>
Probe == /\ phase \in {"match","new","restore"}
         /\ \E ok \in BOOLEAN :
            LET accept == ok \/ (Design = "hash" /\ phase = "match")
                            \/ (Design = "rename" /\ phase = "restore")
            IN /\ ran' = ok
               /\ phase' = IF ~ok /\ phase = "new" THEN "restore" ELSE "done"
               /\ launchFailed' \in IF ~ok /\ phase = "new" THEN BOOLEAN ELSE {launchFailed}
               /\ result' = IF ~accept THEN (IF phase' = "done" THEN "failed" ELSE "none")
                            ELSE IF launchFailed /\ Design # "blame" THEN "stopped" ELSE phase
         /\ UNCHANGED <<ticks,waiting,announced>>
\* A timeout releases only the waiter. A late worker can still finish a safe rollback.
\* Settings can load older history. Add can return directly without reading it.
Direct == /\ waiting /\ phase \in {"done","failed"}
          /\ waiting' = FALSE /\ announced' = IF result = "failed" THEN "startup" ELSE "none"
          /\ UNCHANGED <<launchFailed,phase,result,ran,ticks>>
Report == /\ waiting /\ phase \in {"done","failed"}
          /\ phase' = "report" /\ UNCHANGED <<launchFailed,ticks,waiting,result,ran,announced>>
Return == /\ waiting /\ phase = "report"
          /\ waiting' = FALSE /\ UNCHANGED <<launchFailed,ticks,phase,result,ran>>
          /\ announced' = IF Design = "history" THEN "restore"
                          ELSE IF result = "failed" THEN "startup" ELSE "none"
Tick == /\ waiting /\ ticks < 2 /\ ticks' = ticks + 1
        /\ waiting' = (ticks' < 2 \/ Design = "endless" \/ (phase = "report" /\ Design = "stall"))
        /\ UNCHANGED <<launchFailed,phase,result,ran,announced>>
Next == Direct \/ Choose \/ Probe \/ Report \/ Return \/ Tick \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Tick \/ Return)
FreshNotice == /\ (announced = "restore" => (ran /\ result = "restore"))
               /\ (announced = "startup" => result = "failed")
\* A successful restore after a failed process start must leave the candidate eligible.
Retryable == launchFailed /\ phase \in {"done","report"} => result = IF ran THEN "stopped" ELSE "failed"
Execution == result \in {"match","restore","new","stopped"} => ran
Bounded == ticks = 2 => ~waiting
Released == <>~waiting
=============================================================================
