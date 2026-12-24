---------------------------- MODULE CheckWait ----------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES worker, waiting, result, replies, interrupted
vars == <<worker, waiting, result, replies, interrupted>>

Init == /\ worker = "idle" /\ waiting = TRUE /\ result = "none"
        /\ replies = 0 /\ interrupted = FALSE
Start == /\ worker = "idle"
         /\ worker' \in {"running", "failed"}
         /\ IF worker' = "failed" /\ Design = "escape"
               THEN /\ waiting' = FALSE /\ result' = "escaped" /\ replies' = 0
               ELSE /\ UNCHANGED <<waiting, result, replies>>
         /\ UNCHANGED interrupted
Finish == /\ worker = "running" /\ worker' \in {"success", "failed"}
          /\ UNCHANGED <<waiting, result, replies, interrupted>>
Reply == /\ waiting /\ worker \in {"success", "failed"}
         /\ waiting' = FALSE /\ result' = worker /\ replies' = replies + 1
         /\ UNCHANGED <<worker, interrupted>>
Leave == /\ waiting /\ worker = "running"
         /\ waiting' = FALSE /\ result' \in {"timeout", "interrupt"}
         /\ interrupted' = (result' = "interrupt") /\ replies' = replies + 1
         /\ UNCHANGED worker
Next == Start \/ Finish \/ Reply \/ Leave \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Start) /\ WF_vars(Reply) /\ WF_vars(Leave)
Settles == <>~waiting
OneReply == ~waiting => replies = 1
NoFalseSuccess == result = "success" => worker = "success"
InterruptKept == result = "interrupt" => interrupted
=============================================================================
