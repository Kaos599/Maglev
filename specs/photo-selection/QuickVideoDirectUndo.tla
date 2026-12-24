---- MODULE QuickVideoDirectUndo ----
CONSTANT Design
VARIABLES phase, result, undoReceipt, existing, created
vars == <<phase, result, undoReceipt, existing, created>>

Init ==
    /\ phase = "adding" /\ result \in {"new", "refreshed"}
    /\ undoReceipt = FALSE /\ existing = TRUE /\ created = FALSE

AddReply ==
    /\ phase = "adding" /\ phase' = "added"
    /\ undoReceipt' = (result = "new" \/ Design = "rememberRefresh")
    /\ created' = (result = "new")
    /\ UNCHANGED <<result, existing>>

Undo ==
    /\ phase = "added" /\ phase' = "undone"
    /\ existing' = (existing /\ ~(undoReceipt /\ result = "refreshed"))
    /\ created' = (created /\ ~undoReceipt)
    /\ UNCHANGED <<result, undoReceipt>>

Next == AddReply \/ Undo
Spec == Init /\ [][Next]_vars
KeepsExisting == existing
RemovesNew == phase = "undone" => ~created
====
