---- MODULE QuickVideoUndo ----
CONSTANT Design
VARIABLES queue, entry, owned, preexisting, unmarked, visible, checked
vars == <<queue, entry, owned, preexisting, unmarked, visible, checked>>

Init ==
    /\ queue = "running"
    /\ entry \in {"adding", "added"}
    /\ owned = TRUE /\ preexisting = TRUE /\ unmarked = TRUE
    /\ visible = TRUE /\ checked = FALSE

Stop ==
    /\ queue = "running" /\ queue' = "stopped"
    /\ entry' = IF entry = "adding" THEN "stopped" ELSE entry
    /\ UNCHANGED <<owned, preexisting, unmarked, visible, checked>>

YouUndo ==
    /\ queue \in {"running", "stopped"}
    /\ queue' = IF Design = "forget" THEN "gone" ELSE "undoing"
    /\ UNCHANGED <<entry, owned, preexisting, unmarked, visible, checked>>

Restart ==
    /\ queue # "gone"
    /\ visible' = FALSE /\ checked' = FALSE
    /\ UNCHANGED <<queue, entry, owned, preexisting, unmarked>>

ReadSnapshot ==
    /\ queue = "undoing"
    /\ visible' = TRUE /\ checked' = TRUE
    /\ UNCHANGED <<queue, entry, owned, preexisting, unmarked>>

Remove ==
    /\ queue = "undoing" /\ visible /\ checked
    /\ entry \in {"adding", "added", "stopped"}
    /\ owned' = IF Design = "skipAdding" THEN owned /\ entry # "added" ELSE FALSE
    /\ preexisting' = (preexisting /\ Design # "retryOwns")
    /\ unmarked' = (unmarked /\ Design # "trustId")
    /\ entry' = "removed"
    /\ UNCHANGED <<queue, visible, checked>>

Forget ==
    /\ queue = "undoing" /\ checked /\ entry = "removed"
    /\ queue' = "gone"
    /\ UNCHANGED <<entry, owned, preexisting, unmarked, visible, checked>>

Next == Stop \/ YouUndo \/ Restart \/ ReadSnapshot \/ Remove \/ Forget
Spec == Init /\ [][Next]_vars

KeepOtherDownloads == preexisting /\ unmarked
ReceiptUntilRemoved == queue = "gone" => ~owned
====
