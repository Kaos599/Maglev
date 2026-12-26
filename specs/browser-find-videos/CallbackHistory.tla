-------------------------- MODULE CallbackHistory --------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES stage, delivered, wrong
vars == <<stage, delivered, wrong>>
\* A is still visible while B is expected. B can start and change to H
\* before commit, or become current through same-document traversal.
Init == /\ stage = "pending" /\ delivered = FALSE /\ wrong = FALSE
Advance == /\ ~delivered
           /\ CASE stage = "pending" -> stage' \in {"started", "traversed"}
                [] stage \in {"started", "traversed"} -> stage' = "committed"
                [] stage = "committed" -> stage' = "stopped"
                [] OTHER -> FALSE
           /\ UNCHANGED <<delivered, wrong>>
Visit == /\ ~delivered /\ delivered' = TRUE /\ UNCHANGED stage
         /\ LET stale == stage = "pending"
                accepted == CASE Design = "visibleOnly" -> TRUE
                              [] Design = "dropStopped" -> ~stale /\ stage # "stopped"
                              [] Design = "waitCommit" -> stage \in {"committed", "stopped"}
                              [] Design = "loseTraversal" -> ~stale /\ stage # "traversed"
                              [] OTHER -> stage \in {"started", "traversed", "committed", "stopped"}
            IN wrong' = (accepted = stale)
Next == Advance \/ Visit \/ (delivered /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Visit)
OnlyLive == ~wrong
Processed == <>delivered
=============================================================================
