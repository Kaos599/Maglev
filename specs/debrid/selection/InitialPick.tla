---- MODULE InitialPick ----
EXTENDS FiniteSets
CONSTANT Design
VARIABLES picks, listed, confirmed, started, restarted
vars == <<picks, listed, confirmed, started, restarted>>
Init == /\ picks \in {{}, {"A"}, {"A","B"}}
        /\ listed = {} /\ confirmed = {} /\ started = {} /\ restarted = FALSE
ListFiles == /\ listed = {} /\ listed' \in {{"A"}, {"B"}, {"A","B"}, {"clip"}}
             /\ UNCHANGED <<picks, confirmed, started, restarted>>
\* A and B are distinct paths ending in clip. A shortened list may omit both directories.
Matches == IF listed = {"clip"} THEN {"clip" : x \in picks} ELSE picks \cap listed
Auto == IF picks # {} /\ (Cardinality(Matches) = Cardinality(picks)
                           \/ (Design = "collapse" /\ listed = {"clip"})) THEN Matches
        ELSE IF Cardinality(listed) = 1 /\ (picks = {} \/ Design = "default")
             THEN listed ELSE {}
Wanted == IF confirmed = {} THEN Auto ELSE confirmed
Choose == /\ Wanted = {} /\ confirmed' \in (SUBSET listed) \ {{}}
          /\ UNCHANGED <<picks, listed, started, restarted>>
Restart == /\ listed # {} /\ ~restarted /\ restarted' = TRUE
           /\ UNCHANGED <<picks, listed, confirmed, started>>
Start == /\ Wanted # {} /\ started = {} /\ started' = Wanted
         /\ UNCHANGED <<picks, listed, confirmed, restarted>>
Spec == Init /\ [][ListFiles \/ Choose \/ Restart \/ Start \/ UNCHANGED vars]_vars /\ WF_vars(Start)
Authorized == started # {} => started \subseteq listed /\
              (IF confirmed # {} THEN started = confirmed
               ELSE IF picks # {} THEN started = Matches /\ Cardinality(started) = Cardinality(picks)
               ELSE Cardinality(started) = 1)
Progress == Wanted # {} ~> started # {}
====
