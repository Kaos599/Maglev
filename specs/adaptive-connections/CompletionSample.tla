------------------------- MODULE CompletionSample -------------------------
EXTENDS Naturals

\* Two occupied primary slots represent a full Auto window. A tick can
\* always coincide with new requests. Model a successful finish between
\* ticks, before the coordinator assigns the next queued range.
CONSTANT Mode
VARIABLES phase, available, queued, elapsed, decided, evidence
vars == <<phase, available, queued, elapsed, decided, evidence>>

Init == /\ phase = "opening"
        /\ available \in {"open", "limited", "backoff", "mobile", "retry"}
        /\ queued \in 0..2
        /\ elapsed \in BOOLEAN
        /\ decided = FALSE
        /\ evidence = FALSE

Write == /\ phase = "opening"
         /\ phase' \in {"one", "both"}
         /\ UNCHANGED <<available, queued, elapsed, decided, evidence>>

\* Elapsed abstracts both interval and rate checks by AdaptiveSlots.
Eligible == /\ phase = "both"
            /\ available = "open"
            /\ queued >= 2
            /\ elapsed

Finish == /\ phase \in {"one", "both"}
          /\ phase' = "replaced"
          /\ decided' = (Mode = "unconditional" \/ (Mode = "completion" /\ Eligible))
          /\ evidence' = Eligible
          /\ UNCHANGED <<available, queued, elapsed>>

Next == Write \/ Finish \/ (phase = "replaced" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
RequiresEvidence == decided => evidence
UsesOpportunity == evidence => decided
============================================================================
