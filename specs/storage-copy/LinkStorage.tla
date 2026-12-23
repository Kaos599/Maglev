------------------------------ MODULE LinkStorage ------------------------------
EXTENDS Naturals

CONSTANT Design
VARIABLES state, entry, phoneFree, aFree, bFree, legacy, held, global, directFits
vars == <<state, entry, phoneFree, aFree, bFree, legacy, held, global, directFits>>

Init == /\ entry \in {"refresh", "restart", "queue"}
        /\ state = "NeedsLink"
        /\ phoneFree \in {0, 7, 9}
        /\ aFree \in {0, 6}
        /\ bFree \in {0, 9}
        /\ legacy \in {"active", "published"}
        /\ held = 2
        /\ global = FALSE
        /\ directFits = FALSE

AcceptLink ==
    /\ state = "NeedsLink"
    /\ state' = IF entry = "restart" THEN "Probing" ELSE "Ready"
    /\ held' = IF entry = "restart" THEN 0 ELSE held
    /\ UNCHANGED <<entry, phoneFree, aFree, bFree, legacy, global, directFits>>

LearnSize ==
    /\ state = "Probing"
    /\ state' = "Ready"
    /\ UNCHANGED <<entry, phoneFree, aFree, bFree, legacy, held, global, directFits>>

DestinationFits == IF entry = "queue" THEN bFree >= 6 ELSE aFree >= 6

Decide ==
    /\ state = "Ready"
    /\ global' = (phoneFree = 0 \/ (Design = "global" /\ bFree = 0))
    /\ LET debt == IF legacy = "active" /\ Design # "drop" THEN 4 ELSE 0
       IN directFits' = (phoneFree >= 3 + 1 + debt)
    /\ state' = IF ~global' /\ (DestinationFits \/ Design = "skip")
                THEN "Writing" ELSE "PausedStorage"
    /\ UNCHANGED <<entry, phoneFree, aFree, bFree, legacy, held>>

Next == AcceptLink \/ LearnSize \/ Decide \/ (state \in {"Writing", "PausedStorage"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(AcceptLink) /\ WF_vars(LearnSize) /\ WF_vars(Decide)

OwnDestination == state = "Writing" => DestinationFits
PhoneHold == state \in {"Writing", "PausedStorage"} =>
    (global = (phoneFree = 0) /\ (global => state = "PausedStorage"))
LegacyCopies == state \in {"Writing", "PausedStorage"} =>
    directFits = (phoneFree >= 4 + (IF legacy = "active" THEN 4 ELSE 0))
KeptBytes == entry = "refresh" => held = 2
Settles == <>(state \in {"Writing", "PausedStorage"})
=============================================================================
