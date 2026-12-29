----------------------- MODULE AdaptiveConnections -----------------------
EXTENDS Naturals

\* The existing Room and Boost models own refusal delays and transfer
\* integrity. This model checks which extra lanes Auto may admit.
VARIABLES boost, cap, allowed, running, trial, state, bad
vars == <<boost, cap, allowed, running, trial, state, bad>>
Max == IF boost = 2 THEN 6 ELSE 16
Previous == IF cap = 16 THEN 8 ELSE 4

Init ==
  /\ boost \in {0, 2}
  /\ cap = 4
  /\ allowed = cap
  /\ running = 0
  /\ trial = FALSE
  /\ state = "sampling"
  /\ bad = FALSE

Admit ==
  /\ running < allowed
  /\ running' = running + 1
  /\ UNCHANGED <<boost, cap, allowed, trial, state, bad>>

Finish ==
  /\ running > 0
  /\ running' = running - 1
  /\ UNCHANGED <<boost, cap, allowed, trial, state, bad>>

\* Full window with progress, queued work and no throttle. When a trial
\* is in progress this step represents a measured throughput improvement.
Grow ==
  /\ state = "sampling"
  /\ running = allowed
  /\ cap < Max
  /\ cap' = IF 2 * cap <= Max THEN 2 * cap ELSE Max
  /\ allowed' = cap'
  /\ trial' = TRUE
  /\ bad' = bad \/ allowed < cap
  /\ UNCHANGED <<boost, running, state>>

\* Reducing the ceiling never cancels an active range.
NoGain ==
  /\ state = "sampling"
  /\ trial
  /\ cap' = Previous
  /\ allowed' = cap'
  /\ trial' = FALSE
  /\ state' = "steady"
  /\ UNCHANGED <<boost, running, bad>>

Accept ==
  /\ state = "sampling"
  /\ trial
  /\ cap = Max
  /\ trial' = FALSE
  /\ state' = "steady"
  /\ UNCHANGED <<boost, cap, allowed, running, bad>>

\* A stalled epoch drains all requests. Unmeasured trials may restart
\* only from their baseline. A settled cap and a refusal both survive.
Stall ==
  /\ running > 0
  /\ running' = 0
  /\ cap' = IF trial THEN Previous ELSE cap
  /\ allowed' = IF trial THEN cap' ELSE allowed
  /\ trial' = FALSE
  /\ UNCHANGED <<boost, state, bad>>

Refusal ==
  /\ running > 0
  /\ running' = running - 1
  /\ allowed' = IF running = 1 THEN 1 ELSE IF running <= allowed THEN running - 1 ELSE allowed
  /\ cap' = IF state = "sampling" THEN Max ELSE cap
  /\ state' = "backoff"
  /\ trial' = FALSE
  /\ UNCHANGED <<boost, bad>>

\* Only Room can restore a slot after a refusal, after its wait.
Recover ==
  /\ state = "backoff"
  /\ running = allowed
  /\ allowed < cap
  /\ allowed' = allowed + 1
  /\ running' = running + 1
  /\ UNCHANGED <<boost, cap, trial, state, bad>>

Next == Admit \/ Finish \/ Grow \/ Stall \/ Accept \/ NoGain \/ Refusal \/ Recover
Spec == Init /\ [][Next]_vars
UnderCap == running + boost <= (IF boost = 2 THEN 8 ELSE 16) /\ allowed \in 1..cap /\ cap <= Max
RespectsRoom == ~bad /\ (state = "backoff" => ~trial)
Drains == running > allowed => state # "sampling"
==========================================================================
