-------------------------- MODULE ArchiveHandoff --------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, eligible, allowed, owner, history, actions, retries, success
vars == <<phase, eligible, allowed, owner, history, actions, retries, success>>

Init == /\ phase = "idle" /\ eligible \in BOOLEAN /\ allowed \in BOOLEAN
        /\ owner = TRUE /\ history = FALSE /\ actions = 0 /\ retries = 0
        /\ success = FALSE

Start == /\ phase = "idle" /\ phase' = "requested"
         /\ UNCHANGED <<eligible, allowed, owner, history, actions, retries, success>>
Filter == /\ phase = "requested" /\ phase' = IF allowed THEN "observed" ELSE "closed"
          /\ UNCHANGED <<eligible, allowed, owner, history, actions, retries, success>>
Back == /\ phase \in {"requested", "observed"}
        /\ history' = TRUE
        /\ phase' = IF Design = "early" \/ (phase = "observed" /\ eligible) THEN "queued" ELSE "closed"
        /\ UNCHANGED <<eligible, allowed, owner, actions, retries, success>>
Retire == /\ phase \in {"requested", "observed", "queued", "offered"} /\ owner
          /\ owner' = FALSE
          /\ phase' = IF Design = "stale" THEN phase ELSE "closed"
          /\ UNCHANGED <<eligible, allowed, history, actions, retries, success>>
Offer == /\ phase = "queued" /\ phase' = "offered"
         /\ retries' = IF Design = "automatic" THEN retries + 1 ELSE retries
         /\ UNCHANGED <<eligible, allowed, owner, history, actions, success>>
Listener == /\ allowed /\ phase \in {"requested", "observed", "queued", "offered"}
            /\ phase' = IF Design = "listenerLoses" THEN phase ELSE "closed"
            /\ success' = TRUE
            /\ UNCHANGED <<eligible, allowed, owner, history, actions, retries>>
Retry == /\ phase = "offered" /\ actions' = actions + 1 /\ retries' = retries + 1
         /\ phase' = IF Design = "reusable" THEN phase ELSE "closed"
         /\ UNCHANGED <<eligible, allowed, owner, history, success>>
Next == Start \/ Filter \/ Back \/ Retire \/ Offer \/ Listener \/ Retry
        \/ (phase = "closed" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars

RecoveryEligible == phase \in {"queued", "offered"} => eligible /\ allowed /\ history
RecoveryOwned == phase \in {"queued", "offered"} => owner
UserInitiated == retries <= actions
OneUse == retries <= 1
ListenerWins == success => phase = "closed"
=============================================================================
