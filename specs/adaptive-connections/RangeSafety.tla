-------------------------- MODULE RangeSafety --------------------------
EXTENDS Naturals
CONSTANTS TrustTag, Stale, Forget, SkipWait
VARIABLES phase, time, bound, mixed, early
vars == <<phase, time, bound, mixed, early>>
Init == /\ phase = "prefix" /\ time = 0 /\ bound = 0 /\ mixed = FALSE /\ early = FALSE

\* A prefix survives a reconnect or resume. Both resources give the same tag, or the
\* same date. sameTarget: the same address but for its signature, which a redirect
\* renews with every request. The saved bytes are compared with any other target, and
\* only equal ones are joined.
Body == /\ phase = "prefix"
        /\ \E sameTarget, sameBytes \in BOOLEAN :
              /\ sameTarget => sameBytes
              /\ mixed' = (~sameBytes /\ TrustTag)
              /\ phase' = IF sameBytes \/ TrustTag THEN "done" ELSE "stop"
        /\ UNCHANGED <<time, bound, early>>

\* The sibling names the longer delay. An old write cannot prove current service.
Wait == /\ phase = "prefix"
        /\ phase' = "retry" /\ bound' = 3
        /\ UNCHANGED <<time, mixed, early>>
Reconnect == /\ phase = "retry" /\ phase' = "queued"
             /\ bound' = IF Stale THEN 1 ELSE bound
             /\ UNCHANGED <<time, mixed, early>>
\* A 416 switches to a single GET covering the sleeping worker's range.
Cancel == /\ phase = "retry" /\ phase' = "queued"
          /\ bound' = IF Forget THEN 0 ELSE bound
          /\ UNCHANGED <<time, mixed, early>>
\* A sibling finishes different bytes. Its free slot does not release the refused range.
FreeSlot == /\ phase = "retry" /\ phase' = "queued"
            /\ bound' = IF SkipWait THEN 0 ELSE bound
            /\ UNCHANGED <<time, mixed, early>>
Send == /\ phase = "queued" /\ time >= bound
        /\ phase' = "done" /\ early' = (time < 3)
        /\ UNCHANGED <<time, bound, mixed>>
Tick == /\ time < 3 /\ time' = time + 1
        /\ UNCHANGED <<phase, bound, mixed, early>>
Next == Body \/ Wait \/ Reconnect \/ Cancel \/ FreeSlot \/ Send \/ Tick
        \/ (phase \in {"done","stop"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
OneTarget == ~mixed
Deadline == ~early
=========================================================================
