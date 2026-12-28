------------------------------ MODULE SelectedFileBytes ------------------------------
EXTENDS Naturals
CONSTANT CheckBatch, CheckName, CheckBytes, ChangedAfterFinalCheck, CheckLastLink
VARIABLES phase, displaced, edited, removedCleanEarly, damaged, alias, cutAlias
vars == <<phase, displaced, edited, removedCleanEarly, damaged, alias, cutAlias>>
Init ==
    /\ phase = "ready" /\ displaced = FALSE /\ edited = FALSE
    /\ removedCleanEarly = FALSE /\ damaged = FALSE
    /\ alias = FALSE /\ cutAlias = FALSE
Rename ==
    /\ phase \in {"ready", "validated"} /\ ~displaced
    /\ displaced' = TRUE
    /\ UNCHANGED <<phase, edited, removedCleanEarly, damaged, alias, cutAlias>>
Edit ==
    /\ phase \in {"ready", "validated"} /\ ~edited
    /\ edited' = TRUE
    /\ UNCHANGED <<phase, displaced, removedCleanEarly, damaged, alias, cutAlias>>
Check ==
    /\ phase = "ready"
    /\ phase' = IF CheckBatch /\ (displaced \/ edited) THEN "refused" ELSE "validated"
    /\ removedCleanEarly' = (~CheckBatch /\ (displaced \/ edited))
    /\ UNCHANGED <<displaced, edited, damaged, alias, cutAlias>>
Remove ==
    /\ phase = "validated"
    /\ LET permitted == (~CheckName \/ ~displaced) /\ (~CheckBytes \/ ~edited)
       IN /\ phase' = IF permitted THEN "removed" ELSE "refused"
          /\ UNCHANGED removedCleanEarly
          /\ damaged' = (permitted /\ (displaced \/ edited \/ ChangedAfterFinalCheck))
    /\ UNCHANGED <<displaced, edited, alias, cutAlias>>
AddAlias ==
    /\ phase \in {"ready", "validated"} /\ ~alias
    /\ alias' = TRUE
    /\ UNCHANGED <<phase, displaced, edited, removedCleanEarly, damaged, cutAlias>>
Reclaim ==
    /\ phase = "removed" /\ phase' = "finished"
    /\ cutAlias' = (alias /\ ~CheckLastLink)
    /\ UNCHANGED <<displaced, edited, removedCleanEarly, damaged, alias>>
Next == Rename \/ Edit \/ Check \/ Remove \/ AddAlias \/ Reclaim
Spec == Init /\ [][Next]_vars
OnlyProvenBytes == ~damaged
FullBatchChecked == ~removedCleanEarly
OnlyUnlinkedDescriptorCut == ~cutAlias
=============================================================================
