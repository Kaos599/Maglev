---- MODULE ResumeReconciliation ----
CONSTANT Design
VARIABLES kind, phase, confirmed, rulesInstalled, snapshotValid, released
vars == <<kind, phase, confirmed, rulesInstalled, snapshotValid, released>>

Init ==
    /\ kind \in {"headless", "warm-timeout", "stale-retry"}
    /\ phase = "initial"
    /\ confirmed = FALSE /\ rulesInstalled = FALSE
    /\ snapshotValid = TRUE /\ released = FALSE

InstallRules ==
    /\ kind # "stale-retry" /\ phase = "initial"
    /\ phase' = "ready" /\ rulesInstalled' = TRUE
    /\ UNCHANGED <<kind, confirmed, snapshotValid, released>>

ConfirmLimits ==
    /\ phase = "ready" /\ ~confirmed /\ confirmed' = TRUE
    /\ UNCHANGED <<kind, phase, rulesInstalled, snapshotValid, released>>

Release ==
    /\ kind # "stale-retry" /\ phase \in {"initial", "ready"}
    /\ ((confirmed /\ rulesInstalled)
        \/ (kind = "headless" /\ rulesInstalled /\ Design = "reuse")
        \/ (kind = "warm-timeout" /\ Design = "bypass"))
    /\ released' = TRUE /\ phase' = "done"
    /\ UNCHANGED <<kind, confirmed, rulesInstalled, snapshotValid>>

DiscardStale ==
    /\ kind = "stale-retry" /\ phase = "initial" /\ phase' = "stale"
    /\ snapshotValid' = (Design = "keep")
    /\ UNCHANGED <<kind, confirmed, rulesInstalled, released>>

RevertInputs ==
    /\ phase = "stale" /\ phase' = "reverted"
    /\ UNCHANGED <<kind, confirmed, rulesInstalled, snapshotValid, released>>

Reconcile ==
    /\ phase = "reverted"
    /\ phase' = "done" /\ released' = ~snapshotValid
    /\ UNCHANGED <<kind, confirmed, rulesInstalled, snapshotValid>>

Next == InstallRules \/ ConfirmLimits \/ Release \/ DiscardStale \/ RevertInputs \/ Reconcile
Spec == Init /\ [][Next]_vars
HeadlessConfirmed == (kind = "headless" /\ released) => confirmed
TimeoutReconciled == (kind = "warm-timeout" /\ released) => (confirmed /\ rulesInstalled)
RevertedRetryCompletes == (kind = "stale-retry" /\ phase = "done") => released
====
