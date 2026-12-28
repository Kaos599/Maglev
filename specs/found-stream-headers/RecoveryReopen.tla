---- MODULE RecoveryReopen ----
EXTENDS Naturals

VARIABLES phase, revision, link, observed, proof
vars == <<phase, revision, link, observed, proof>>
Plans == {"match", "wrong audio", "changed length"}
Tracks == {"video", "audio"}

Init ==
    /\ phase = "held"
    /\ revision = 0
    /\ link = "old"
    /\ observed = [t \in Tracks |-> "unknown"]
    /\ proof = "none"

Begin(plan) ==
    /\ phase \in {"held", "reopen"}
    /\ phase' = IF phase = "held" THEN "verify" ELSE "reverify"
    /\ proof' = plan
    /\ observed' = [t \in Tracks |-> "unknown"]
    /\ UNCHANGED <<revision, link>>

Check(t) ==
    /\ phase \in {"verify", "reverify"}
    /\ observed[t] = "unknown"
    /\ observed' = [observed EXCEPT
        ![t] = IF (proof = "wrong audio" /\ t = "audio") \/ proof = "changed length"
               THEN "different" ELSE "equal"]
    /\ UNCHANGED <<phase, revision, link, proof>>

Invalidate ==
    /\ phase \in {"verify", "reverify", "paused", "runner"}
    /\ revision < 2
    /\ phase' = IF link = "old" THEN "held" ELSE "reopen"
    /\ revision' = revision + 1
    /\ proof' = "none"
    /\ observed' = [t \in Tracks |-> "unknown"]
    /\ UNCHANGED link

Commit(pause) ==
    /\ phase = "verify"
    /\ \A t \in Tracks : observed[t] = "equal"
    /\ phase' = IF pause THEN "paused" ELSE "runner"
    /\ link' = "fresh"
    /\ UNCHANGED <<revision, observed, proof>>

Start ==
    /\ phase \in {"reverify", "paused"}
    /\ \A t \in Tracks : observed[t] = "equal"
    /\ phase' = "runner"
    /\ UNCHANGED <<revision, link, observed, proof>>

Append(plan, authority) ==
    /\ phase = "runner"
    /\ plan = proof
    /\ authority = revision
    /\ phase' = "appended"
    /\ UNCHANGED <<revision, link, observed, proof>>

Reset ==
    /\ \/ phase = "appended"
       \/ /\ phase = "reverify"
          /\ \E t \in Tracks : observed[t] = "different"
    /\ phase' = "fresh"
    /\ proof' = "none"
    /\ observed' = [t \in Tracks |-> "unknown"]
    /\ UNCHANGED <<revision, link>>

NetworkHold ==
    /\ phase = "verify"
    /\ phase' = "blocked"
    /\ UNCHANGED <<revision, link, observed, proof>>

HoldKeepsOldLink == phase = "blocked" => link = "old"

Next ==
    \/ NetworkHold
    \/ Reset
    \/ \E plan \in Plans : Begin(plan)
    \/ \E t \in Tracks : Check(t)
    \/ Invalidate
    \/ \E pause \in BOOLEAN : Commit(pause)
    \/ Start
    \/ \E plan \in Plans, authority \in 0..2 : Append(plan, authority)

Spec == Init /\ [][Next]_vars
WriterHasProof ==
    phase \in {"runner", "appended"} =>
        /\ proof = "match"
        /\ link = "fresh"
        /\ \A t \in Tracks : observed[t] = "equal"

VolatileProofDropped == phase \in {"held", "reopen", "fresh"} => proof = "none"
====
