----------------------------- MODULE Publication -----------------------------
EXTENDS Naturals, FiniteSets

CONSTANT Design
VARIABLES owner, saved, recheck, pause, plan, reserved
vars == <<owner, saved, recheck, pause, plan, reserved>>

Init ==
    /\ owner = "old" /\ saved = TRUE /\ recheck = "idle"
    /\ pause = "none" /\ plan = "idle" /\ reserved = <<0, 0>>

Detach ==
    /\ recheck = "idle"
    /\ owner' = "none" /\ recheck' = "gap"
    /\ saved' = (Design # "deleteFirst")
    /\ UNCHANGED <<pause, plan, reserved>>

Finish ==
    /\ recheck = "gap"
    /\ recheck' = "finished" /\ owner' = "new" /\ saved' = TRUE
    /\ UNCHANGED <<pause, plan, reserved>>

Abandon ==
    /\ recheck = "gap" /\ recheck' = "abandoned"
    /\ UNCHANGED <<owner, saved, pause, plan, reserved>>

PauseAll ==
    /\ recheck = "gap" /\ pause = "none"
    /\ pause' = IF Design = "invisible" THEN "missed" ELSE "kept"
    /\ UNCHANGED <<owner, saved, recheck, plan, reserved>>

ValidateTick ==
    /\ owner = "old" /\ plan = "idle" /\ plan' = "validated"
    /\ UNCHANGED <<owner, saved, recheck, pause, reserved>>

ApplyTick ==
    /\ plan = "validated" /\ plan' = "done"
    /\ pause' = IF owner = "new" /\ pause = "kept" /\ Design = "earlyCheck"
                THEN "overwritten" ELSE pause
    /\ UNCHANGED <<owner, saved, recheck, reserved>>

Reserve(i) ==
    /\ reserved[i] = 0
    /\ reserved' = [reserved EXCEPT ![i] =
          IF Design = "savedMax" THEN 1 ELSE Cardinality({j \in 1..2 : reserved[j] # 0}) + 1]
    /\ UNCHANGED <<owner, saved, recheck, pause, plan>>

Next == Detach \/ Finish \/ Abandon \/ PauseAll \/ ValidateTick \/ ApplyTick
        \/ (\E i \in 1..2 : Reserve(i))
Spec == Init /\ [][Next]_vars

SavedRowSurvives == saved
PauseReachedRow == pause # "missed"
PauseSurvivesTick == pause # "overwritten"
UniquePendingIds == reserved[1] = 0 \/ reserved[2] = 0 \/ reserved[1] # reserved[2]
=============================================================================
