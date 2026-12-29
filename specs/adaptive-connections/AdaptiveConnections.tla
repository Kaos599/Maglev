----------------------- MODULE AdaptiveConnections -----------------------
EXTENDS Naturals

\* One Auto run. A plan of 4 to 32 is a fresh, unthrottled compact layout.
\* Headers counts distinct, validated first responses while the first wave is open.
VARIABLES plan, cap, allowed, running, headers, opening, trial, state, bad
vars == <<plan, cap, allowed, running, headers, opening, trial, state, bad>>
Long == 0
Boost == 1
Compact == plan \in 4..32
Max == IF Compact THEN plan ELSE IF plan = Boost THEN 6 ELSE 16
Off == 33
Double == IF 2 * cap <= Max THEN 2 * cap ELSE Max
Previous == IF cap > 16 THEN 16 ELSE IF cap > 8 THEN 8 ELSE 4

Init ==
  /\ plan \in {Long, Boost} \cup (4..32)
  /\ cap = 4
  /\ allowed = cap
  /\ running = 0
  /\ headers = IF Compact /\ Max > 4 THEN 0 ELSE Off
  /\ opening = FALSE
  /\ trial = FALSE
  /\ state = "sampling"
  /\ bad = FALSE

Admit ==
  /\ running < allowed
  /\ running' = running + 1
  /\ UNCHANGED <<plan, cap, allowed, headers, opening, trial, state, bad>>

Finish ==
  /\ running > 0
  /\ running' = running - 1
  /\ headers' = Off
  /\ UNCHANGED <<plan, cap, allowed, opening, trial, state, bad>>

\* During warmup no slot has been recycled, so a count represents the bit set.
Verify ==
  /\ headers # Off
  /\ headers < running
  /\ headers' = headers + 1
  /\ UNCHANGED <<plan, cap, allowed, running, opening, trial, state, bad>>

\* The first reporting deadline, a retry or a limit can end the shortcut.
CloseWave ==
  /\ headers # Off
  /\ headers' = Off
  /\ UNCHANGED <<plan, cap, allowed, running, opening, trial, state, bad>>

HeaderGrow ==
  /\ headers # Off
  /\ headers = running
  /\ running = allowed
  /\ cap < Max
  /\ state = "sampling"
  /\ ~trial
  /\ cap' = Double
  /\ allowed' = cap'
  /\ headers' = IF cap' = Max THEN Off ELSE headers
  /\ opening' = TRUE
  /\ bad' = bad \/ allowed < cap \/ headers # cap \/ ~Compact
  /\ UNCHANGED <<plan, running, trial, state>>

\* An eligible progress sample confirms all provisional opening slots together.
\* Subsequent rate trials compare against this count, not the original four.
ConfirmOpening ==
  /\ opening
  /\ headers = Off
  /\ running = allowed
  /\ opening' = FALSE
  /\ UNCHANGED <<plan, cap, allowed, running, headers, trial, state, bad>>

\* A complete window with progress, queued work and no throttle. A prior
\* rate trial must have improved throughput by more than five percent.
Grow ==
  /\ state = "sampling"
  /\ headers = Off
  /\ ~opening
  /\ running = allowed
  /\ cap < Max
  /\ cap' = Double
  /\ allowed' = cap'
  /\ trial' = TRUE
  /\ bad' = bad \/ allowed < cap
  /\ UNCHANGED <<plan, running, headers, opening, state>>

NoGain ==
  /\ state = "sampling"
  /\ trial
  /\ running = allowed
  /\ cap' = Previous
  /\ allowed' = cap'
  /\ trial' = FALSE
  /\ state' = "steady"
  /\ UNCHANGED <<plan, running, headers, opening, bad>>

Accept ==
  /\ state = "sampling"
  /\ trial
  /\ running = allowed
  /\ cap = Max
  /\ trial' = FALSE
  /\ state' = "steady"
  /\ UNCHANGED <<plan, cap, allowed, running, headers, opening, bad>>

Stall ==
  /\ running > 0
  /\ running' = 0
  /\ headers' = Off
  /\ cap' = IF opening THEN 4 ELSE IF trial THEN Previous ELSE cap
  /\ allowed' = IF opening \/ trial THEN cap' ELSE allowed
  /\ trial' = FALSE
  /\ opening' = FALSE
  /\ UNCHANGED <<plan, state, bad>>

Refusal ==
  /\ running > 0
  /\ running' = running - 1
  /\ allowed' = IF running = 1 THEN 1 ELSE IF running <= allowed THEN running - 1 ELSE allowed
  /\ cap' = IF state = "sampling" THEN Max ELSE cap
  /\ state' = "backoff"
  /\ headers' = Off
  /\ opening' = FALSE
  /\ trial' = FALSE
  /\ UNCHANGED <<plan, bad>>

\* Only Room can restore a slot after a refusal, after its wait.
Recover ==
  /\ state = "backoff"
  /\ running = allowed
  /\ allowed < cap
  /\ allowed' = allowed + 1
  /\ running' = running + 1
  /\ UNCHANGED <<plan, cap, headers, opening, trial, state, bad>>

Next == Admit \/ Finish \/ Verify \/ CloseWave \/ HeaderGrow \/ ConfirmOpening
        \/ Grow \/ Stall \/ Accept \/ NoGain \/ Refusal \/ Recover
Spec == Init /\ [][Next]_vars
UnderCap == running <= Max /\ allowed \in 1..cap /\ cap <= Max
RespectsRoom == ~bad /\ (state = "backoff" => ~trial /\ ~opening /\ headers = Off)
Drains == running > allowed => state # "sampling"
FirstWave == /\ headers # Off => Compact /\ headers <= running /\ state = "sampling" /\ ~trial
             /\ opening => Compact /\ cap > 4 /\ ~trial /\ state = "sampling"
==========================================================================
