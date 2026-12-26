---------------------------- MODULE RepeatDownload ----------------------------
CONSTANT ClearOnRetry
VARIABLES phase, loaded
vars == <<phase, loaded>>
Init == /\ phase = "offered" /\ loaded = TRUE
Retry == /\ phase = "offered" /\ phase' = "pending"
         /\ loaded' = IF ClearOnRetry THEN FALSE ELSE loaded
File == /\ phase = "pending" /\ phase' = "attachment" /\ UNCHANGED loaded
NextTap == /\ phase = "attachment"
           /\ phase' = (IF loaded THEN "armed" ELSE "missed") /\ UNCHANGED loaded
NewPage == /\ phase = "pending" /\ phase' = "started" /\ loaded' = FALSE
Next == Retry \/ File \/ NextTap \/ NewPage
        \/ (phase \in {"armed", "missed", "started"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
Repeatable == phase # "missed"
FreshDocument == phase = "started" => ~loaded
=============================================================================
