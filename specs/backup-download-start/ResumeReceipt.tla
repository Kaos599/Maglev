---------------------------- MODULE ResumeReceipt ----------------------------
CONSTANT Broken
VARIABLES row, receipt, admitted
vars == <<row, receipt, admitted>>
Held == {"paused", "first-check-held"}
Init == /\ row \in (Held \cup {"active", "failed", "choice", "waiting", "missing", "storage"})
        /\ receipt = "none"
        /\ admitted = FALSE
Resume == /\ row' = IF row \in Held THEN "active" ELSE row
          /\ admitted' = (row \in Held)
          /\ receipt' = CASE row \in Held -> "started"
                         [] row = "storage" -> "held"
                         [] row = "missing" -> "missing"
                         [] Broken -> "started"
                         [] OTHER -> "none"
Spec == Init /\ [][Resume]_vars
AccurateReceipt == (receipt = "started") <=> admitted
=============================================================================
