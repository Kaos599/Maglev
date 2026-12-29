-------------------------- MODULE SafContentProof --------------------------
CONSTANT Broken
VARIABLES receipt, file, readable, debt, removedEdited
vars == <<receipt, file, readable, debt, removedEdited>>
Init == /\ receipt \in {"legacy", "content"}
        /\ file = "original" /\ readable = TRUE /\ debt = TRUE /\ removedEdited = FALSE
\* An edit can preserve all the metadata present in the receipt.
Edit == /\ file = "original" /\ file' = "edited"
        /\ UNCHANGED <<receipt, readable, debt, removedEdited>>
Toggle == /\ readable' = ~readable /\ UNCHANGED <<receipt, file, debt, removedEdited>>
Delete ==
  /\ debt /\ readable /\ file # "gone"
  /\ (receipt = "content" /\ file = "original") \/ Broken = "metadata"
  /\ file' = "gone" /\ removedEdited' = (removedEdited \/ file = "edited")
  /\ UNCHANGED <<receipt, readable, debt>>
RemoveOutside ==
  /\ file # "gone" /\ file' = "gone" /\ UNCHANGED <<receipt, readable, debt, removedEdited>>
Settle ==
  /\ debt
  /\ file = "gone" \/ (receipt = "content" /\ readable /\ file = "edited") \/ Broken = "unknown"
  /\ debt' = FALSE /\ UNCHANGED <<receipt, file, readable, removedEdited>>
Next == Edit \/ Toggle \/ Delete \/ RemoveOutside \/ Settle
Spec == Init /\ [][Next]_vars
EditedSurvives == ~removedEdited
LegacyNeedsAbsence == receipt # "legacy" \/ debt \/ file = "gone"
=============================================================================
