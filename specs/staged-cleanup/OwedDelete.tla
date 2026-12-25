---------------------------- MODULE OwedDelete ----------------------------
CONSTANT Design

\* A removed torrent's published file. The delete can fail, access can be lost, the process can die, the user can change
\* the file, and the same torrent can be downloaded again into the same folder.
VARIABLES file,     \* own, changed (no longer matches its proof), gone
          row,      \* the torrent is in the list
          receipt,  \* the torrent's own proof
          owed,     \* the proof kept for a delete still to make
          access, wanted, badDelete
vars == <<file, row, receipt, owed, access, wanted, badDelete>>

Init == /\ file = "own" /\ row = TRUE /\ receipt = TRUE /\ owed = FALSE /\ access = TRUE /\ wanted = FALSE
        /\ badDelete = FALSE

\* The kept proof is saved before the torrent's own receipt goes.
Remove == /\ row /\ receipt /\ ~wanted
          /\ row' = FALSE /\ receipt' = FALSE /\ owed' = TRUE /\ wanted' = TRUE
          /\ UNCHANGED <<file, access, badDelete>>

\* A try reads the document, asks for the delete and reads it again. A provider can refuse or fail.
Try(works) ==
    /\ owed
    /\ LET deletes == works /\ access /\ file = "own"
           left == IF deletes THEN "gone" ELSE file
           known == access
       IN /\ file' = left
          /\ badDelete' = (badDelete \/ (deletes /\ ~wanted))
          /\ owed' = IF Design = "dropOnFailure" THEN FALSE
                     ELSE ~(known /\ left # "own")
    /\ UNCHANGED <<row, receipt, access, wanted>>

Change == /\ file = "own" /\ file' = "changed" /\ UNCHANGED <<row, receipt, owed, access, wanted, badDelete>>
Lose == /\ access /\ access' = FALSE /\ UNCHANGED <<file, row, receipt, owed, wanted, badDelete>>
PickAgain == /\ ~access /\ access' = TRUE /\ UNCHANGED <<file, row, receipt, owed, wanted, badDelete>>

\* A new download of the torrent finds its old file whole and relies on it. That takes the proof back.
AddAgain == /\ ~row /\ access /\ file = "own" /\ row' = TRUE /\ wanted' = FALSE
            /\ receipt' = owed
            /\ owed' = IF Design = "staleOwed" THEN owed ELSE FALSE
            /\ UNCHANGED <<file, access, badDelete>>

Next == Remove \/ Try(TRUE) \/ Try(FALSE) \/ Change \/ Lose \/ PickAgain \/ AddAgain
Spec == Init /\ [][Next]_vars /\ WF_vars(PickAgain) /\ SF_vars(Try(TRUE))

\* While a removed torrent's own file is still there, something can still prove it and try again.
ProofKept == (wanted /\ file = "own") => owed
RelyingSafe == ~badDelete
Settles == [](wanted => <>(~wanted \/ file # "own"))
=============================================================================
