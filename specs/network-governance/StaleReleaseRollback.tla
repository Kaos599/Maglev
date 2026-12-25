-------------------------- MODULE StaleReleaseRollback --------------------------
CONSTANT Design
Ordinary == {"wifi_only", "charging", "schedule"}
Tags == Ordinary \cup {"startup", "fgs_timeout"}
Other == "unrelated"
VARIABLES phase, changed, tag, dispatched, replied, installed, restored, unknown, inFlightStart
vars == <<phase, changed, tag, dispatched, replied, installed, restored, unknown, inFlightStart>>

Init ==
    /\ phase = "pass" /\ changed = FALSE /\ tag = "none"
    /\ dispatched = {} /\ replied = {}
    /\ installed \in {held \cup {Other} : held \in SUBSET Tags}
    /\ restored = {} /\ unknown = {} /\ inFlightStart = FALSE

Publish ==
    /\ phase \in {"pass", "native", "reply"} /\ ~changed /\ changed' = TRUE
    /\ UNCHANGED <<phase, tag, dispatched, replied, installed, restored, unknown, inFlightStart>>

Admit ==
    /\ phase = "pass" /\ ~changed /\ tag' \in Tags \ dispatched
    /\ ("startup" = tag' => Ordinary \subseteq replied)
    /\ ("fgs_timeout" = tag' => Ordinary \subseteq replied /\ "startup" \notin installed)
    /\ dispatched' = dispatched \cup {tag'} /\ phase' = "native"
    /\ UNCHANGED <<changed, replied, installed, restored, unknown, inFlightStart>>

NativeRelease ==
    /\ phase = "native" /\ phase' = "reply"
    /\ installed' \in {installed, installed \ {tag}}
    \* Other guards unrelated work. An eligible transfer may start when its last live tag is cleared.
    /\ inFlightStart' = (inFlightStart \/ (changed /\ tag \in installed /\ installed' \cap Tags = {}))
    /\ UNCHANGED <<changed, tag, dispatched, replied, restored, unknown>>

Reply ==
    /\ phase = "reply"
    /\ replied' \in (IF tag \notin installed THEN {replied, replied \cup {tag}} ELSE {replied})
    /\ phase' = "pass"
    /\ UNCHANGED <<changed, tag, dispatched, installed, restored, unknown, inFlightStart>>

RevertSet ==
    IF Design = "startup-only" THEN dispatched \cap {"startup"}
    ELSE IF Design = "acked-only" THEN replied
    ELSE dispatched

Abort ==
    /\ phase = "pass" /\ changed /\ phase' = "rollback"
    /\ UNCHANGED <<changed, tag, dispatched, replied, installed, restored, unknown, inFlightStart>>

Rehold ==
    /\ phase = "rollback"
    /\ \E t \in RevertSet \ restored:
        /\ restored' = restored \cup {t}
        /\ installed' \in {installed, installed \cup {t}}
        /\ unknown' \in (IF t \in installed' THEN {unknown, unknown \cup {t}} ELSE {unknown \cup {t}})
    /\ UNCHANGED <<phase, changed, tag, dispatched, replied, inFlightStart>>

Reconcile ==
    /\ phase = "rollback" /\ restored = RevertSet /\ phase' = "reconcile"
    /\ UNCHANGED <<changed, tag, dispatched, replied, installed, restored, unknown, inFlightStart>>

Next == Publish \/ Admit \/ NativeRelease \/ Reply \/ Abort \/ Rehold \/ Reconcile
Spec == Init /\ [][Next]_vars

RollbackBeforeReconcile == phase = "reconcile" => restored = dispatched
KnownHoldsAreInstalled == (restored \ unknown) \subseteq installed
UnrelatedHoldSurvives == Other \in installed
NoInFlightStart == ~inFlightStart
=============================================================================
