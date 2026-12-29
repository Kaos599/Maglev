---- MODULE ListCadence ----
EXTENDS Integers
CONSTANT Design
VARIABLES now, succeeded, lastTogether, enabled, missed
vars == <<now, succeeded, lastTogether, enabled, missed>>
Rows == {"sources", "ad"}
Fresh(at) == at >= 0 /\ at <= now /\ now - at < 24
Due == {row \in Rows : ~Fresh(succeeded[row])}
LegacyWaiting == Fresh(lastTogether) /\ (\A row \in Rows : succeeded[row] = -1)
EligibleRows == IF enabled /\ ~LegacyWaiting THEN Due ELSE {}
Init == /\ now = 0
        /\ succeeded = [row \in Rows |-> -1]
        /\ lastTogether \in {-1, 0}
        /\ enabled = TRUE
        /\ missed = FALSE
Tick == /\ now < 48 /\ now' = now + 1
        /\ UNCHANGED <<succeeded, lastTogether, enabled, missed>>
Switch == /\ enabled' = ~enabled
          /\ UNCHANGED <<now, succeeded, lastTogether, missed>>
Visit ==
    LET planned == IF enabled /\ (Design = "independent" \/ ~Fresh(lastTogether))
                   THEN EligibleRows ELSE {}
    IN \E completed \in SUBSET planned :
       /\ succeeded' = [row \in Rows |-> IF row \in completed THEN now ELSE succeeded[row]]
       /\ lastTogether' = IF completed # {} /\ (\A row \in Rows : Fresh(succeeded'[row]))
                          THEN now ELSE lastTogether
       /\ missed' = (planned # EligibleRows)
       /\ UNCHANGED <<now, enabled>>
Next == Tick \/ Switch \/ Visit
Spec == Init /\ [][Next]_vars
Independent == ~missed
====
