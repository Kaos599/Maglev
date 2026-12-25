----------------------------- MODULE Handoff -----------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES longer, phase, snapshot, settings, intact, saved
vars == <<longer, phase, snapshot, settings, intact, saved>>
Init == /\ longer \in BOOLEAN /\ phase = "deferred" /\ snapshot = "none"
        /\ settings = TRUE /\ intact = TRUE /\ saved = "A"
Snapshot == /\ snapshot = "none" /\ snapshot' = phase
            /\ UNCHANGED <<longer, phase, settings, intact, saved>>
Retry == /\ phase = "deferred"
         /\ phase' = IF longer /\ Design # "truncate" THEN "refused" ELSE "live"
         /\ intact' = ~(longer /\ phase' = "live")
         /\ UNCHANGED <<longer, snapshot, settings, saved>>
Sweep == /\ snapshot \in {"deferred","live","refused"}
         /\ snapshot' = "done"
         /\ settings' = ~(snapshot = "deferred" /\ phase = "live" /\ Design = "prune")
         /\ UNCHANGED <<longer, phase, intact, saved>>
Remove == /\ phase = "live" /\ phase' = "gone" /\ saved' = "none"
          /\ UNCHANGED <<longer, snapshot, settings, intact>>
Reuse == /\ phase = "gone" /\ phase' \in {"reused", "moved"} /\ saved' = "B"
         /\ UNCHANGED <<longer, snapshot, settings, intact>>
\* Only moved shares A's hash. Both replacements have a distinct live handle B.
LateWrite == /\ phase \in {"gone","reused","moved"} /\ phase' = IF phase = "gone" THEN "gone" ELSE "done"
             /\ saved' = IF (Design = "overwrite" /\ phase = "reused")
                             \/ (Design = "hashOnly" /\ phase = "moved")
                          THEN "A" ELSE saved
             /\ UNCHANGED <<longer, snapshot, settings, intact>>
Next == Snapshot \/ Retry \/ Sweep \/ Remove \/ Reuse \/ LateWrite \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Retry)
Safe == intact /\ settings /\ (phase = "gone" => saved = "none")
        /\ (phase \in {"reused","moved","done"} => saved = "B")
Settles == <>(phase # "deferred")
==========================================================================
