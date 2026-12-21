------------------------ MODULE PreviewWindow ------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Design
VARIABLES visible, running, shown, failed, stable
vars == <<visible,running,shown,failed,stable>>
Tiles == 1..4
Waiting == visible \ (running \cup shown \cup failed)
Init == /\ visible = {} /\ running = {} /\ shown = {} /\ failed = {} /\ stable = FALSE
Scroll == /\ ~stable /\ visible' \in {v \in SUBSET Tiles : Cardinality(v) <= 3}
          /\ shown' = IF Design = "retain" THEN shown ELSE shown \cap visible'
          /\ failed' = failed \cap visible'
          /\ UNCHANGED <<running,stable>>
Rest == /\ ~stable /\ stable' = TRUE /\ UNCHANGED <<visible,running,shown,failed>>
Start == /\ Cardinality(running) < 2 \/ Design = "unbounded"
         /\ \E t \in Waiting : running' = running \cup {t}
         /\ UNCHANGED <<visible,shown,failed,stable>>
Finish == /\ \E t \in running, ok \in BOOLEAN :
                /\ running' = running \ {t}
                /\ shown' = IF ok /\ (t \in visible \/ Design = "late") THEN shown \cup {t} ELSE shown
                /\ failed' = IF ~ok /\ t \in visible THEN failed \cup {t} ELSE failed
          /\ UNCHANGED <<visible,stable>>
Done == stable /\ running = {} /\ Waiting = {}
Next == Scroll \/ Rest \/ Start \/ Finish \/ (Done /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Rest) /\ WF_vars(Start) /\ WF_vars(Finish)
VisibleOnly == shown \subseteq visible /\ Cardinality(shown) <= 3
Bounded == Cardinality(running) <= 2
Settles == <>Done
======================================================================
