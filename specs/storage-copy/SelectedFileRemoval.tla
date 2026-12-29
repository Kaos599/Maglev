------------------------- MODULE SelectedFileRemoval -------------------------
EXTENDS Naturals
CONSTANT CheckInstance, CheckPath
VARIABLES instance, path, captured, requested, lease, removedWrong
vars == <<instance, path, captured, requested, lease, removedWrong>>

Init ==
    /\ instance = 1 /\ path = "first.bin"
    /\ captured = 0 /\ requested = "none" /\ lease = FALSE /\ removedWrong = FALSE

Select ==
    /\ captured = 0 /\ captured' = instance /\ requested' = path
    /\ UNCHANGED <<instance, path, lease, removedWrong>>

Replace ==
    /\ ~lease /\ instance = 1 /\ instance' = 2 /\ path' = path
    /\ UNCHANGED <<captured, requested, lease, removedWrong>>

StaleIndex ==
    /\ ~lease /\ path = "first.bin" /\ path' = "other.bin"
    /\ UNCHANGED <<instance, captured, requested, lease, removedWrong>>

Admit ==
    /\ captured > 0 /\ ~lease /\ lease' = TRUE
    /\ UNCHANGED <<instance, path, captured, requested, removedWrong>>

Mutate ==
    /\ lease /\ lease' = FALSE
    /\ LET exact == captured = instance /\ requested = path
           allowed == (~CheckInstance \/ instance = captured) /\ (~CheckPath \/ path = requested)
       IN removedWrong' = (removedWrong \/ (allowed /\ ~exact))
    /\ UNCHANGED <<instance, path, captured, requested>>

Next == Select \/ Replace \/ StaleIndex \/ Admit \/ Mutate
Spec == Init /\ [][Next]_vars
OnlySelectedFile == ~removedWrong
=============================================================================
