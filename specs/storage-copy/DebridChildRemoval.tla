--------------------------- MODULE DebridChildRemoval ---------------------------
EXTENDS Naturals
CONSTANT CheckSelection, CheckWorker
VARIABLES child, registered, selected, pending, confirmed, removedWrong
vars == <<child, registered, selected, pending, confirmed, removedWrong>>

Init ==
    /\ child = 0 /\ registered = 0 /\ selected = 0 /\ pending = FALSE
    /\ confirmed = FALSE /\ removedWrong = FALSE

Start ==
    /\ child = 0 /\ ~confirmed
    /\ child' = 1 /\ registered' = 1
    /\ UNCHANGED <<selected, pending, confirmed, removedWrong>>

Capture ==
    /\ ~pending /\ ~confirmed
    /\ pending' = TRUE /\ selected' = child
    /\ UNCHANGED <<child, registered, confirmed, removedWrong>>

DownloadAgain ==
    /\ child = 1 /\ child' = 2
    /\ UNCHANGED <<registered, selected, pending, confirmed, removedWrong>>

Restart == UNCHANGED vars

Accept ==
    /\ pending /\ ~confirmed
    /\ (selected = 0 => registered = 0)
    /\ (registered > 0 => selected > 0)
    /\ confirmed' = TRUE /\ pending' = FALSE
    /\ UNCHANGED <<child, registered, selected, removedWrong>>

RemoveExpected ==
    /\ confirmed /\ child > 0 /\ selected > 0
    /\ (CheckSelection => child = selected)
    /\ removedWrong' = (removedWrong \/ child # selected)
    /\ child' = 0
    /\ UNCHANGED <<registered, selected, pending, confirmed>>

BackgroundCleanup ==
    /\ confirmed /\ child > 0
    /\ (CheckWorker => registered > 0 /\ child = registered /\ child = selected)
    /\ removedWrong' = (removedWrong \/ child # selected)
    /\ child' = 0
    /\ UNCHANGED <<registered, selected, pending, confirmed>>

Next == Start \/ Capture \/ DownloadAgain \/ Restart \/ Accept \/ RemoveExpected \/ BackgroundCleanup
Spec == Init /\ [][Next]_vars
OnlyConfirmedChild == ~removedWrong
=============================================================================
