---- MODULE ReceiptHistory ----
CONSTANT Design
VARIABLES phase, confirmed, authority, deleted, retained, visible, dismissed
vars == <<phase,confirmed,authority,deleted,retained,visible,dismissed>>
\* A legacy "added" flag might have come from a lookup. Only a fresh receipt grants removal.
Init == /\ phase = "saved" /\ confirmed \in BOOLEAN /\ authority = FALSE
        /\ deleted = FALSE /\ retained = FALSE /\ visible = FALSE /\ dismissed = FALSE
Load == /\ phase = "saved" /\ phase' = "loaded"
        /\ authority' = (confirmed \/ Design = "trustLegacy")
        /\ UNCHANGED <<confirmed,deleted,retained,visible,dismissed>>
Cancel == /\ phase = "loaded" /\ phase' = "end" /\ deleted' = authority
          /\ retained' = ~confirmed /\ visible' = (~confirmed /\ Design # "loseLegacy")
        /\ UNCHANGED <<confirmed,authority,dismissed>>
Resend == /\ phase = "loaded" /\ phase' = "endedNew" /\ retained' = TRUE
          /\ visible' = (Design # "hide") /\ authority' = FALSE
          /\ UNCHANGED <<confirmed,deleted,dismissed>>
Prune == /\ phase = "endedNew" /\ phase' = "end"
         /\ visible' = (Design # "prune")
         /\ UNCHANGED <<confirmed,authority,deleted,retained,dismissed>>
Forget == /\ phase = "end" /\ ~dismissed /\ dismissed' = TRUE /\ visible' = FALSE
          /\ UNCHANGED <<phase,confirmed,authority,deleted,retained>>
Disconnect == /\ phase = "saved" /\ phase' = "awaitingReply"
              /\ UNCHANGED <<confirmed,authority,deleted,retained,visible,dismissed>>
EarlyForget == /\ phase = "awaitingReply" /\ Design = "forgetBusy" /\ dismissed' = TRUE
               /\ UNCHANGED <<phase,confirmed,authority,deleted,retained,visible>>
Reply == /\ phase = "awaitingReply" /\ phase' = "end" /\ retained' = TRUE /\ visible' = TRUE
         /\ UNCHANGED <<confirmed,authority,deleted,dismissed>>
Pending == phase = "awaitingReply" => ~dismissed
Next == Disconnect \/ EarlyForget \/ Reply \/ Load \/ Cancel \/ Resend \/ Prune \/ Forget
Spec == Init /\ [][Next \/ UNCHANGED vars]_vars
Confirmed == deleted => confirmed
Visible == (retained /\ ~dismissed) => visible
====
