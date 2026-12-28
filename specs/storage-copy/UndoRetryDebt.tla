---------------------------- MODULE UndoRetryDebt ---------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES status, automatic, debt, confirmed, replayed
vars == <<status, automatic, debt, confirmed, replayed>>
Init == /\ status = "undoing" /\ automatic = 0 /\ debt = TRUE
        /\ confirmed = FALSE /\ replayed = FALSE
ConfirmEntry == /\ status = "undoing" /\ ~confirmed
                /\ confirmed' = TRUE /\ UNCHANGED <<status, automatic, debt, replayed>>
DispatchedAgain == /\ status = "undoing" /\ confirmed /\ Broken = "replay"
                   /\ replayed' = TRUE /\ UNCHANGED <<status, automatic, debt, confirmed>>
PassFailed == /\ status = "undoing"
              /\ IF automatic < 1 \/ (Broken = "loop" /\ automatic < 2)
                    THEN /\ automatic' = automatic + 1 /\ status' = status
                    ELSE /\ automatic' = automatic /\ status' = "undoIncomplete"
              /\ UNCHANGED <<debt, confirmed, replayed>>
ExplicitRetry == /\ status = "undoIncomplete" /\ debt
                 /\ status' = "undoing" /\ automatic' = 0
                 /\ UNCHANGED <<debt, confirmed, replayed>>
Complete == /\ status = "undoing" /\ confirmed
            /\ status' = "undone" /\ debt' = FALSE
            /\ UNCHANGED <<automatic, confirmed, replayed>>
Dismiss == /\ (status = "undone" \/ (Broken = "dismiss" /\ status = "undoIncomplete"))
           /\ status' = "dismissed" /\ UNCHANGED <<automatic, debt, confirmed, replayed>>
Next == ConfirmEntry \/ DispatchedAgain \/ PassFailed \/ ExplicitRetry \/ Complete \/ Dismiss
Spec == Init /\ [][Next]_vars
BoundedAutomatic == automatic <= 1
NoConfirmedReplay == ~replayed
RecoverableDebt == status = "undoIncomplete" => debt /\ ENABLED ExplicitRetry
NoDismissedDebt == status = "dismissed" => ~debt
=============================================================================
