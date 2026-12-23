------------------------ MODULE CancelledDocument ------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES row, worker, intent, owner, record, proof, foreignDeleted
vars == <<row, worker, intent, owner, record, proof, foreignDeleted>>
Init == /\ row = TRUE /\ worker = "writing" /\ intent = "none"
        /\ owner = "ours" /\ record = FALSE /\ proof = TRUE /\ foreignDeleted = FALSE
Remove == /\ row /\ intent = "none"
          /\ intent' \in {"keep", "delete"} /\ row' = FALSE
          /\ record' = (worker = "finished" /\ intent' = "delete" /\ Design # "lost")
          /\ UNCHANGED <<worker, owner, proof, foreignDeleted>>
Finish == /\ worker = "writing" /\ worker' = "finished"
          /\ record' = (~row /\ intent = "delete" /\ Design # "lost")
          /\ UNCHANGED <<row, intent, owner, proof, foreignDeleted>>
\* Once the process is gone, a provider can reuse the same URI for another file.
Restart == /\ ~row /\ worker = "finished" /\ record /\ owner # "missing"
           /\ proof' = FALSE /\ owner' \in {"ours", "foreign"}
           /\ UNCHANGED <<row, worker, intent, record, foreignDeleted>>
\* A failed call no longer proves what now occupies the URI.
FailDelete == /\ record /\ proof /\ proof' = FALSE
              /\ UNCHANGED <<row, worker, intent, owner, record, foreignDeleted>>
Reassign == /\ record /\ ~proof /\ owner # "missing" /\ owner' = "foreign"
            /\ UNCHANGED <<row, worker, intent, record, proof, foreignDeleted>>
Delete == /\ record /\ (proof \/ Design = "unsafe")
          /\ foreignDeleted' = (foreignDeleted \/ owner = "foreign")
          /\ owner' = "missing" /\ record' = FALSE /\ proof' = FALSE
          /\ UNCHANGED <<row, worker, intent>>
Settled == ~row /\ worker = "finished" /\ (intent = "keep" \/ owner = "missing")
Next == Remove \/ Finish \/ Restart \/ FailDelete \/ Reassign \/ Delete
        \/ (Settled /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
Tracked == ~row /\ intent = "delete" /\ worker = "finished" /\ owner # "missing" => record
Keep == intent = "keep" => owner # "missing"
NoForeignDelete == ~foreignDeleted
=============================================================================
