---- MODULE StartupRelease ----
CONSTANT Design
VARIABLES phase, network, observed, nativeHold, startupHeld, staleAdmission
vars == <<phase, network, observed, nativeHold, startupHeld, staleAdmission>>

Init ==
    /\ phase = "rules" /\ network = 0 /\ observed = 0 /\ nativeHold = FALSE
    /\ startupHeld = TRUE /\ staleAdmission = FALSE

ApplyRules ==
    /\ phase = "rules" /\ phase' = "ready"
    /\ nativeHold' = (observed = 1)
    /\ UNCHANGED <<network, observed, startupHeld, staleAdmission>>

PublishDefault ==
    /\ phase \in {"ready", "waiting", "in-jni", "ack"} /\ network = 0 /\ network' = 1
    /\ (Design # "beforeNews" \/ phase = "waiting")
    /\ UNCHANGED <<phase, observed, nativeHold, startupHeld, staleAdmission>>

WaitForNews ==
    /\ phase = "ready"
    /\ phase' = "waiting"
    /\ UNCHANGED <<network, observed, nativeHold, startupHeld, staleAdmission>>

AdmitStartup ==
    /\ phase = "waiting"
    /\ LET current == network = observed \/ Design \in {"stale", "beforeNews"}
       IN /\ phase' = IF current THEN "in-jni" ELSE "rules"
          /\ observed' = IF current THEN observed ELSE network
          /\ staleAdmission' = (staleAdmission \/ (current /\ network # observed))
    /\ UNCHANGED <<network, nativeHold, startupHeld>>

NativeRelease ==
    /\ phase = "in-jni" /\ phase' = "ack" /\ startupHeld' = FALSE
    /\ UNCHANGED <<network, observed, nativeHold, staleAdmission>>

Acknowledge ==
    /\ phase = "ack"
    /\ phase' = IF network = observed \/ Design = "stale-ack" THEN "released" ELSE "reconcile"
    /\ UNCHANGED <<network, observed, nativeHold, startupHeld, staleAdmission>>

Reconcile ==
    /\ phase = "reconcile" /\ phase' = "rules"
    /\ startupHeld' = TRUE /\ observed' = network
    /\ UNCHANGED <<network, nativeHold, staleAdmission>>

Next == ApplyRules \/ PublishDefault \/ WaitForNews \/ AdmitStartup \/ NativeRelease \/ Acknowledge \/ Reconcile
Spec == Init /\ [][Next]_vars
    /\ WF_vars(ApplyRules) /\ WF_vars(WaitForNews) /\ WF_vars(AdmitStartup) /\ WF_vars(NativeRelease)
    /\ WF_vars(Acknowledge) /\ WF_vars(Reconcile)

StartupCovered == ~staleAdmission
NoStaleAck == phase = "released" => (observed = network /\ ~startupHeld /\ (network = 1 => nativeHold))
StartupSettles == <>(phase = "released")
====
