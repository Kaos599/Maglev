---- MODULE CreateOwner ----
CONSTANT Design
VARIABLES phase, busy, sent, owner, receipt, authority, retained, deleted, answered
vars == <<phase, busy, sent, owner, receipt, authority, retained, deleted, answered>>
Init == /\ phase = "adding" /\ busy = TRUE /\ sent = TRUE /\ owner = "A"
        /\ receipt = "none" /\ authority = FALSE /\ retained = FALSE /\ deleted = FALSE /\ answered = FALSE
Cancel == /\ phase = "adding" /\ phase' = "cancelled" /\ UNCHANGED <<busy,sent,owner,receipt,authority,retained,deleted,answered>>
Replace == /\ phase = "adding" /\ phase' = "foreign" /\ UNCHANGED <<busy,sent,owner,receipt,authority,retained,deleted,answered>>
Resend ==
  /\ phase = "foreign" /\ (~busy \/ Design = "reset")
  /\ phase' = "new" /\ owner' = "B" /\ sent' = FALSE
  /\ retained' = (retained \/ receipt # "none")
  /\ receipt' = "none" /\ authority' = FALSE /\ UNCHANGED <<busy,deleted,answered>>
Reply(ours) ==
  /\ answered' = TRUE /\ busy /\ busy' = FALSE
  /\ sent' = FALSE
  /\ receipt' = IF sent THEN (IF ours THEN "added" ELSE "existing") ELSE receipt
  /\ authority' = (sent /\ ours)
  /\ UNCHANGED <<phase,owner,retained,deleted>>
Lost == /\ busy /\ busy' = FALSE /\ UNCHANGED <<phase,sent,owner,receipt,authority,retained,deleted,answered>>
Remove ==
  /\ phase = "cancelled" /\ ~busy
  /\ deleted' = IF Design = "guess" THEN (sent \/ authority) ELSE authority
  /\ phase' = "done" /\ UNCHANGED <<busy,sent,owner,receipt,authority,retained,answered>>
Next == Cancel \/ Replace \/ Resend \/ Reply(TRUE) \/ Reply(FALSE) \/ Lost \/ Remove
Spec == Init /\ [][Next \/ UNCHANGED vars]_vars
NoForeignDelete == deleted => authority /\ receipt = "added" /\ owner = "A"
NoLostReply == (answered /\ phase = "new") => retained
====
