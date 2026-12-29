----------------------------- MODULE UndoOutcome ----------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES receipt, snapshot, answer, queue, removed, unconfirmed, attempts
vars == <<receipt, snapshot, answer, queue, removed, unconfirmed, attempts>>

Init == /\ receipt \in {"own", "missing", "stale"}
        /\ snapshot \in {"complete", "incomplete"}
        /\ answer \in {"removed", "partial", "busy", "stale"}
        /\ queue = "undoing" /\ removed = FALSE /\ unconfirmed = FALSE /\ attempts = 0

Inspect == /\ queue = "undoing"
           /\ snapshot = "incomplete"
           /\ queue' = IF Broken = "snapshot" THEN "undone" ELSE queue
           /\ UNCHANGED <<receipt, snapshot, answer, removed, unconfirmed, attempts>>
Refresh == /\ queue = "undoing" /\ snapshot = "incomplete" /\ snapshot' = "complete"
           /\ UNCHANGED <<receipt, answer, queue, removed, unconfirmed, attempts>>
Reject == /\ queue = "undoing" /\ snapshot = "complete"
          /\ receipt # "own"
          /\ queue' = IF Broken = "receipt" THEN "undone" ELSE "undoIncomplete"
          /\ unconfirmed' = TRUE
          /\ UNCHANGED <<receipt, snapshot, answer, removed, attempts>>
Dispatch == /\ queue = "undoing" /\ snapshot = "complete" /\ receipt = "own"
            /\ attempts < 3
            /\ attempts' = attempts + 1
            /\ queue' = CASE answer = "removed" -> "undone"
                         [] answer = "busy" -> "undoing"
                         [] Broken = "partial" -> "undone"
                         [] OTHER -> "undoIncomplete"
            /\ removed' = (answer = "removed")
            /\ unconfirmed' = (answer \in {"partial", "stale"})
            /\ UNCHANGED <<receipt, snapshot, answer>>
Next == Inspect \/ Refresh \/ Reject \/ Dispatch
Spec == Init /\ [][Next]_vars
CompleteOnlyWhenConfirmed == queue = "undone" => snapshot = "complete" /\ receipt = "own" /\ removed /\ ~unconfirmed
NoUnprovenDispatch == attempts > 0 => receipt = "own"
=============================================================================
