------------------------- MODULE QueueRetryAdmission -------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES queue, staged, admitted, worker, alive, intent
vars == <<queue, staged, admitted, worker, alive, intent>>

Init == /\ queue = "done" /\ staged = FALSE /\ admitted = FALSE /\ worker = FALSE /\ alive = TRUE /\ intent = FALSE
Prepare == /\ alive /\ queue = "done" /\ ~intent
           /\ staged' = TRUE /\ intent' = TRUE /\ UNCHANGED <<queue, admitted, worker, alive>>
Save == /\ alive /\ intent /\ staged /\ queue = "done"
        /\ queue' = "running" /\ admitted' = TRUE /\ intent' = FALSE
        /\ UNCHANGED <<staged, worker, alive>>
Fail == /\ alive /\ intent /\ intent' = FALSE
        /\ admitted' = (Broken = "grant")
        /\ UNCHANGED <<queue, staged, worker, alive>>
Undo == /\ alive /\ queue \in {"done", "running"}
        /\ queue' = "undoing" /\ intent' = FALSE /\ admitted' = FALSE
        /\ worker' = (Broken # "undo")
        /\ UNCHANGED <<staged, alive>>
Kill == /\ alive /\ alive' = FALSE /\ worker' = FALSE /\ intent' = FALSE
        /\ UNCHANGED <<queue, staged, admitted>>
Restart == /\ ~alive /\ alive' = TRUE /\ worker' = (queue = "undoing")
           /\ UNCHANGED <<queue, staged, admitted, intent>>
Next == Prepare \/ Save \/ Fail \/ Undo \/ Kill \/ Restart
Spec == Init /\ [][Next]_vars
PublishedGrant == admitted => queue = "running" /\ staged
UndoScheduled == (alive /\ queue = "undoing") => worker
=============================================================================
