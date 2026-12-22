---- MODULE Producer ----
EXTENDS Naturals
CONSTANT Design
VARIABLES event, primary, recovery, current, stage, root
vars == <<event, primary, recovery, current, stage, root>>
Init ==
    /\ event \in {"direct", "internal", "external", "remove"}
    /\ root = "unknown"
    /\ primary = IF event = "remove" THEN "seen" ELSE "active"
    /\ recovery = "none" /\ current = primary /\ stage = 0
Obligation == CASE event = "remove" -> "absent"
                   [] event = "direct" \/ Design = "currentOnly" -> "unresolved"
                   [] OTHER -> "waiting"
Record(failure) ==
    /\ stage = 0 /\ stage' = 1 /\ UNCHANGED <<event, root>>
    /\ current' = Obligation
    /\ primary' = IF failure THEN primary ELSE current'
    /\ recovery' = IF failure /\ Design # "forget" THEN current' ELSE "none"
Restart ==
    /\ stage = 1 /\ stage' = 2
    /\ root' \in {"internal", "external"}
    /\ current' = IF recovery # "none" THEN recovery ELSE primary
    /\ UNCHANGED <<primary, recovery, event>>
Resolve ==
    /\ stage = 2 /\ stage' = 3
    /\ current' = CASE current = "absent" -> "fresh"
                     [] current = "unresolved" ->
                       IF Design = "currentOnly" THEN
                         IF event = root THEN "waiting" ELSE "pending"
                       ELSE IF event = "direct" /\ Design # "wait" THEN "pending" ELSE "waiting"
                     [] OTHER -> current
    /\ UNCHANGED <<primary, recovery, event, root>>
Next == Record(TRUE) \/ Record(FALSE) \/ Restart \/ Resolve \/ (stage = 3 /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
Durable == stage = 2 => current = Obligation
Correct == stage = 3 => current = CASE event = "remove" -> "fresh"
                                    [] event = "direct" -> "pending"
                                    [] OTHER -> "waiting"
Recovers == <>(stage = 3)
====
