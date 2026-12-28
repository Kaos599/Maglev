----------------------------- MODULE SelectedFileStop -----------------------------
EXTENDS TLC
CONSTANT CheckMissing
VARIABLES present, confirmed, retired, removedRestored
vars == <<present, confirmed, retired, removedRestored>>

Init ==
    /\ present = FALSE /\ confirmed = FALSE /\ retired = FALSE /\ removedRestored = FALSE

Select ==
    /\ ~present /\ confirmed' = TRUE
    /\ UNCHANGED <<present, retired, removedRestored>>

Restore ==
    /\ ~retired /\ present' = TRUE
    /\ UNCHANGED <<confirmed, retired, removedRestored>>

Stop ==
    /\ confirmed /\ ~retired /\ (~CheckMissing \/ ~present)
    /\ retired' = TRUE /\ removedRestored' = present
    /\ UNCHANGED <<confirmed, present>>

Next == Select \/ Restore \/ Stop
Spec == Init /\ [][Next]_vars
RestoredFileStays == ~removedRestored
=============================================================================
