------------------------ MODULE Preflight ------------------------
CONSTANT Design
VARIABLES phase, stopped, blocked, planned, actual, owner, result, size
vars == <<phase, stopped, blocked, planned, actual, owner, result, size>>
Dir(b) == IF b THEN "parent" ELSE "type"
Init == /\ phase = "poll" /\ stopped \in BOOLEAN /\ blocked \in BOOLEAN
        /\ owner \in {"parent", "type", "none"} /\ size \in {"same", "different", "unknown"}
        /\ planned = "none" /\ actual = "none" /\ result = "none"
Poll == /\ phase = "poll"
        /\ phase' = IF stopped THEN "prompt" ELSE "decision"
        /\ result' = IF stopped THEN (IF Design = "restart" THEN "restart" ELSE IF Design = "loop" THEN "retry" ELSE "stop") ELSE "none"
        /\ planned' = IF Design = "assumeType" THEN "type" ELSE Dir(blocked)
        /\ UNCHANGED <<stopped, blocked, actual, owner, size>>
\* Only an explicit tap may start the engine. A failure leaves the prompt available.
Recover == /\ phase = "prompt"
           /\ \/ /\ phase' = "poll" /\ stopped' = FALSE /\ result' = "none" /\ planned' = "none"
              \/ /\ phase' = "done" /\ result' \in {"cancel","failed"} /\ UNCHANGED <<stopped, planned>>
           /\ UNCHANGED <<blocked, actual, owner, size>>
\* One intervening change to writability before add, or no change.
Commit == /\ phase = "decision" /\ phase' = "done"
          /\ actual' \in {"parent","type"}
          /\ result' = IF Design # "late" /\ actual' # planned THEN "recheck"
                       ELSE IF planned = owner THEN "conflict" ELSE "new"
          /\ UNCHANGED <<stopped, blocked, planned, owner, size>>
\* No saved bytes and no validator. A known contradiction must still veto a refresh.
Refresh == /\ phase = "decision" /\ planned = owner /\ phase' = "done"
           /\ result' = IF size = "different" /\ Design # "ignoreSize" THEN "reject" ELSE "bind"
           /\ UNCHANGED <<stopped, blocked, planned, actual, owner, size>>
Next == Poll \/ Recover \/ Commit \/ Refresh \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Poll) /\ WF_vars(Recover) /\ WF_vars(Commit)
ReadOnly == result # "restart"
Recovery == phase = "prompt" => result = "stop" /\ stopped
Destination == phase = "decision" => planned = Dir(blocked)
Reservation == result = "new" => actual = planned /\ actual # owner
Consistent == result = "bind" => size # "different"
Settles == <>(phase = "done")
====
