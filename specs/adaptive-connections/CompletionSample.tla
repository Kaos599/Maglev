------------------------- MODULE CompletionSample -------------------------
EXTENDS Naturals

\* A successful range ends between ticks. Two occupied slots represent
\* the initial group, four an outstanding trial. One sibling can retry a
\* partial range while the coordinator collects the successful worker.
CONSTANT Mode
VARIABLES phase, queued, trial, speed, block, attempt, proof, cap, running
vars == <<phase, queued, trial, speed, block, attempt, proof, cap, running>>
Width == IF trial THEN 4 ELSE 2
Init == /\ phase = "reading"
        /\ queued \in 0..5
        /\ trial \in BOOLEAN
        \* A full sample with >5% but <50% gain on a pending short
        \* startup trial keeps its current width. "gain" earns growth.
        /\ speed \in (IF trial THEN {"incomplete", "flat", "modest", "gain"}
                     ELSE {"incomplete", "flat", "gain"})
        \* "silent": a sibling that had moved brings nothing any more, so its slot says nothing about the width.
        /\ block \in {"open", "limited", "backoff", "mobile", "waiting", "silent"}
        /\ attempt = 1
        /\ proof \in {0, 1}
        /\ cap = Width
        /\ running = Width

Retry == /\ phase = "reading" /\ attempt = 1 /\ proof = 1
         /\ attempt' = 2
         /\ UNCHANGED <<phase, queued, trial, speed, block, proof, cap, running>>
Write == /\ phase = "reading" /\ proof < attempt
         /\ proof' = attempt
         /\ UNCHANGED <<phase, queued, trial, speed, block, attempt, cap, running>>

\* Finish removes one worker. A single queued range can replace it but
\* cannot use a larger cap. A measured no-gain trial can still drain.
Finish == /\ phase = "reading"
          /\ phase' = "joined"
          /\ running' = running - 1
          /\ cap' = IF Mode = "tick" \/ (block # "open" /\ ~(Mode = "silent" /\ block = "silent")) \/ speed = "incomplete"
                        \/ (IF Mode = "stale" THEN proof = 0 ELSE proof # attempt)
                        \/ (Mode = "skipLast" /\ queued < 2)
                    THEN cap
                    ELSE IF trial /\ speed = "flat" THEN 2
                    ELSE IF speed = "modest" /\ Mode # "growModest" THEN cap
                    ELSE IF queued >= 2 THEN 2 * cap ELSE cap
          /\ UNCHANGED <<queued, trial, speed, block, attempt, proof>>

Refill == /\ phase = "joined"
          /\ phase' = "refilled"
          /\ running' = IF running >= cap THEN running
                         ELSE IF running + queued < cap THEN running + queued ELSE cap
          /\ UNCHANGED <<queued, trial, speed, block, attempt, proof, cap>>

Next == Write \/ Retry \/ Finish \/ Refill \/ (phase = "refilled" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars

RequiresEvidence == running > Width => (proof = attempt /\ speed # "incomplete" /\ block = "open")
UsesOpportunity == (phase = "refilled" /\ queued >= 2 /\ proof = attempt
                    /\ speed = "gain" /\ block = "open") => running > Width
DrainsFlatTrial == (phase = "refilled" /\ proof = attempt /\ trial /\ queued > 0
                    /\ speed = "flat" /\ block = "open") => running = Width - 1
KeepsModestTrial == (phase = "refilled" /\ trial /\ proof = attempt
                     /\ speed = "modest" /\ block = "open") => cap = Width
NoSpareWork == queued <= 1 => cap <= Width
============================================================================
