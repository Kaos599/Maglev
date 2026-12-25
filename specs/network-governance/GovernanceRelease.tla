---- MODULE GovernanceRelease ----
CONSTANT Design
VARIABLES phase, blocked, observed, scheduleHeld, otherHold, staleAdmission
vars == <<phase, blocked, observed, scheduleHeld, otherHold, staleAdmission>>

Init ==
    /\ phase = "holds" /\ blocked = FALSE /\ observed = FALSE
    /\ scheduleHeld = TRUE /\ otherHold = FALSE /\ staleAdmission = FALSE

PublishScheduleHold ==
    /\ phase \in {"holds", "ready", "waiting", "in-jni", "ack"}
    /\ ~blocked /\ blocked' = TRUE
    /\ (Design # "before-news" \/ phase = "waiting")
    /\ UNCHANGED <<phase, observed, scheduleHeld, otherHold, staleAdmission>>

InstallHolds ==
    /\ phase = "holds"
    /\ otherHold' = TRUE /\ scheduleHeld' = (scheduleHeld \/ observed)
    /\ phase' = IF observed THEN "settled" ELSE "ready"
    /\ UNCHANGED <<blocked, observed, staleAdmission>>

PrepareRelease ==
    /\ phase = "ready"
    /\ phase' = IF blocked = observed THEN "waiting" ELSE "reconcile"
    /\ UNCHANGED <<blocked, observed, scheduleHeld, otherHold, staleAdmission>>

AdmitRelease ==
    /\ phase = "waiting"
    /\ LET allowed == blocked = observed \/ Design = "before-news"
       IN /\ phase' = IF allowed THEN "in-jni" ELSE "reconcile"
          /\ staleAdmission' = (staleAdmission \/ (allowed /\ blocked # observed))
    /\ UNCHANGED <<blocked, observed, scheduleHeld, otherHold>>

NativeRelease ==
    /\ phase = "in-jni" /\ phase' = "ack" /\ scheduleHeld' = FALSE
    /\ UNCHANGED <<blocked, observed, otherHold, staleAdmission>>

Acknowledge ==
    /\ phase = "ack"
    /\ phase' = IF blocked = observed \/ Design = "stale-ack" THEN "settled" ELSE "reconcile"
    /\ UNCHANGED <<blocked, observed, scheduleHeld, otherHold, staleAdmission>>

Reconcile ==
    /\ phase = "reconcile" /\ phase' = "holds" /\ observed' = blocked
    /\ UNCHANGED <<blocked, scheduleHeld, otherHold, staleAdmission>>

Next == PublishScheduleHold \/ InstallHolds \/ PrepareRelease \/ AdmitRelease \/
        NativeRelease \/ Acknowledge \/ Reconcile
Spec == Init /\ [][Next]_vars
    /\ WF_vars(InstallHolds) /\ WF_vars(PrepareRelease) /\ WF_vars(AdmitRelease)
    /\ WF_vars(NativeRelease) /\ WF_vars(Acknowledge) /\ WF_vars(Reconcile)

NoStaleRelease == ~staleAdmission
HoldsFirst == phase \in {"ready", "waiting", "in-jni", "ack", "settled"} => otherHold
SettledUsesLiveInput == phase = "settled" => scheduleHeld = blocked
Settles == <>(phase = "settled")
====
