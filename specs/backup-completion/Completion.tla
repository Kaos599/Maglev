------------------------- MODULE Completion -------------------------
CONSTANT Broken
VARIABLES op, phase, durable, live, sent, ack, credit, warning, retry
vars == <<op, phase, durable, live, sent, ack, credit, warning, retry>>
Cases == {"empty", "failedDetail", "privateWithOther", "folderFull", "pagesFull",
          "browser", "assistant", "schedule", "missingLink", "completeLink", "fits"}
Blocked == op \in {"empty", "failedDetail", "folderFull", "pagesFull"}
Native == op \in {"schedule", "missingLink", "completeLink"}
Init == /\ op \in Cases /\ phase = "check"
        /\ durable = FALSE /\ live = FALSE /\ sent = FALSE /\ ack = FALSE
        /\ credit = FALSE /\ warning = FALSE /\ retry = FALSE
Check == /\ phase = "check"
         /\ phase' = IF Blocked /\ Broken # op THEN "stop" ELSE "save"
         /\ UNCHANGED <<op, durable, live, sent, ack, credit, warning, retry>>
Fail == /\ phase = "save" /\ ~durable /\ phase' = "stop"
        /\ live' = (Broken = "publish" /\ op \in {"browser", "assistant"})
        /\ sent' = (Broken = "push" /\ op = "schedule")
        /\ UNCHANGED <<op, durable, ack, credit, warning, retry>>
Commit == /\ phase = "save" /\ durable' = TRUE /\ phase' = "publish"
          /\ warning' = (op = "missingLink" /\ ~(retry /\ Broken = "forget"))
          /\ UNCHANGED <<op, live, sent, ack, credit, retry>>
Publish == /\ phase = "publish" /\ live' = TRUE
           /\ sent' = Native /\ credit' = ~Native
           /\ phase' = IF Native THEN "wait" ELSE "done"
           /\ UNCHANGED <<op, durable, ack, warning, retry>>
Answer(ok) == /\ phase = "wait" /\ ack' = ok
              /\ credit' = (ok \/ (Broken = "ack" /\ op = "schedule"))
              /\ phase' = IF ok THEN "done" ELSE "failed"
              /\ UNCHANGED <<op, durable, live, sent, warning, retry>>
Retry == /\ phase = "failed" /\ ~retry /\ retry' = TRUE /\ phase' = "check"
         /\ warning' = FALSE /\ credit' = FALSE
         /\ UNCHANGED <<op, durable, live, sent, ack>>
Next == Check \/ Fail \/ Commit \/ Publish \/ Answer(TRUE) \/ Answer(FALSE) \/ Retry \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
Preflight == Blocked => ~durable /\ ~credit
CommitFirst == (live \/ sent) => durable
Acknowledged == credit => durable /\ (~Native \/ ack)
Disclose == phase \in {"done", "failed"} => warning = (op = "missingLink")
Complete == phase = "done" => credit
=============================================================================
