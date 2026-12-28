--------------------------- MODULE Preservation ---------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Broken
VARIABLES phase, pages, incoming, clear, tabs, failed
vars == <<phase, pages, incoming, clear, tabs, failed>>

Init == /\ phase = "ready" /\ pages = {"local"} /\ tabs = {"open"}
        /\ incoming \in {{"local"}, {"a"}, {"a", "b"}}
        /\ clear = FALSE /\ failed = FALSE

Browser == /\ phase = "ready" /\ phase' = "browser"
           /\ clear' = (Broken = "policy")
           /\ UNCHANGED <<tabs, pages, incoming, failed>>
Insert == /\ phase = "browser" /\ phase' = "imported"
          /\ failed' = (Cardinality(pages \union incoming) > 2 /\ Broken # "overflow")
          /\ pages' = IF failed' THEN pages ELSE pages \union incoming
          /\ UNCHANGED <<tabs, incoming, clear>>
Prune == /\ phase = "imported" /\ phase' = "done"
         /\ pages' = IF clear THEN {} ELSE IF Cardinality(pages) > 2 THEN pages \ {"local"} ELSE pages
         /\ tabs' = IF clear THEN {} ELSE tabs
         /\ UNCHANGED <<incoming, clear, failed>>
Next == Browser \/ Insert \/ Prune \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
SurvivesRestart == "local" \in pages /\ "open" \in tabs
AtomicOutcome == phase = "imported" =>
    IF failed THEN pages = {"local"} ELSE incoming \subseteq pages
=============================================================================
