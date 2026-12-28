---------------------------- MODULE HttpRestore ----------------------------
CONSTANT Broken
VARIABLES phase, outcome, live, receipt, reused, touched
vars == <<phase, outcome, live, receipt, reused, touched>>
Init == /\ phase = "adding"
        /\ outcome \in {"fresh", "conflict", "refreshed", "invalid"}
        /\ live = "previous" /\ receipt = "none" /\ touched = "none" /\ reused = FALSE
Add == /\ phase = "adding" /\ phase' = "ready"
       /\ live' = IF outcome = "fresh" THEN "addition" ELSE live
       /\ touched' = IF outcome = "conflict" /\ Broken = "refresh" THEN live ELSE touched
       /\ receipt' = CASE outcome = "fresh" -> "addition"
                        [] outcome = "refreshed" /\ Broken = "receipt" -> live
                        [] OTHER -> "none"
       /\ UNCHANGED <<outcome, reused>>
Replace == /\ phase = "ready" /\ live = "addition"
           /\ live' = "replacement" /\ reused' = (Broken = "reuse")
           /\ UNCHANGED <<phase, outcome, receipt, touched>>
Start == /\ phase = "ready" /\ phase' = "done"
         /\ touched' = IF receipt = live \/ (receipt = "addition" /\ reused) THEN live ELSE touched
         /\ UNCHANGED <<outcome, live, receipt, reused>>
Next == Add \/ Replace \/ Start \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
NoExistingMutation == touched \notin {"previous", "replacement"}
ReceiptFromAdd == receipt # "none" => outcome = "fresh"
FreshCanStart == phase = "done" /\ live = "addition" => touched = "addition"
=============================================================================
