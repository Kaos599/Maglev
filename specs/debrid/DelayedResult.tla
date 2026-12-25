--------------------------- MODULE DelayedResult ---------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES action, stage, session, applied, receipt, cooldown, nameSet
vars == <<action, stage, session, applied, receipt, cooldown, nameSet>>
Writes == {"created","deleted","stallDeleted"}
Refresh == {"refreshRefused","refreshChanged","refreshSuccess","retry"}
Removal == {"removeError","skip","stallError"}
Reads == {"lookup","preflight","cloud","list","childError","startError"}
Init == /\ action \in Writes \cup Refresh \cup Removal \cup Reads
        /\ stage = "waiting" /\ session = "original"
        /\ applied = FALSE /\ receipt = FALSE /\ cooldown = FALSE /\ nameSet = FALSE
Rotate == /\ stage # "done" /\ session = "original"
          /\ session' \in {"different","sameText","disconnected"}
          /\ UNCHANGED <<action,stage,applied,receipt,cooldown,nameSet>>
Receive == /\ stage = "waiting" /\ stage' = "reply"
           /\ UNCHANGED <<action,session,applied,receipt,cooldown,nameSet>>
Commit ==
  /\ stage = "reply" /\ stage' = "done"
  /\ LET current == session = "original"
         unsafe == (Design = "refresh" /\ action \in Refresh)
                \/ (Design = "removal" /\ action \in Removal)
                \/ (Design = "read" /\ action \in Reads)
     IN /\ applied' = (action \notin Writes /\ (current \/ unsafe))
        /\ cooldown' = (action \in Refresh /\ (current \/ Design = "timer"))
        /\ nameSet' = (action = "created" /\ (current \/ Design = "name"))
        /\ receipt' = (action \in Writes /\ (current \/ Design # "forget"))
  /\ UNCHANGED <<session,action>>
Next == Rotate \/ Receive \/ Commit \/ (stage = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Receive) /\ WF_vars(Commit)
SessionOnly == (applied \/ nameSet) => session = "original"
NoStaleDelay == cooldown => session = "original"
KeepReceipt == stage = "done" => (receipt = (action \in Writes))
CurrentHandled == (stage = "done" /\ action \notin Writes /\ session = "original") => applied
Settled == <>(stage = "done")
=============================================================================
