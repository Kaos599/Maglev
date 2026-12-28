------------------------- MODULE ReviewFive -------------------------
CONSTANT Broken
VARIABLES issue, phase, local, written, credit, notice
vars == <<issue, phase, local, written, credit, notice>>
Init == /\ issue \in {"bookmark", "browser", "transfer", "partial", "ok"}
        /\ phase = "check" /\ local = "original" /\ written = FALSE
        /\ credit = FALSE /\ notice = FALSE
Check == /\ phase = "check"
         /\ phase' = IF issue = "transfer" /\ Broken # "transfer" THEN "failed" ELSE "commit"
         /\ UNCHANGED <<issue, local, written, credit, notice>>
Commit == /\ phase = "commit"
          /\ local' = IF issue = "bookmark" /\ Broken = "bookmark" THEN "lost" ELSE local
          /\ written' = (issue = "ok" \/ (issue = "transfer" /\ Broken = "transfer"))
          /\ credit' = (issue = "ok" \/ (issue = "browser" /\ Broken = "browser"))
          /\ notice' = (issue = "partial" /\ Broken # "partial")
          /\ phase' = "done"
          /\ UNCHANGED issue
Next == Check \/ Commit \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
Preserve == local = "original"
Accurate == issue = "browser" => ~credit
Identity == issue = "transfer" => ~written
Warn == (issue = "partial" /\ phase = "done") => notice
=============================================================================
