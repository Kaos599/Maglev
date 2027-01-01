--------------------------- MODULE TrialAnswer ---------------------------
EXTENDS Naturals

\* An extra lane has a shorter initial timeout than the server retry delay.
\* Requeue is the only way a coordinator can discard an unanswered trial.
CONSTANT CancelBackoff
VARIABLES age, phase, earliest, early
vars == <<age, phase, earliest, early>>
Timeout == 2
RetryAfter == 3
Init == /\ age = 0
        /\ phase = "asking"
        /\ earliest = 0
        /\ early = FALSE

Tick == /\ age < Timeout + RetryAfter
        /\ age' = age + 1
        /\ UNCHANGED <<phase, earliest, early>>

Answer == /\ phase = "asking"
          /\ age <= Timeout
          /\ phase' = "backoff"
          /\ earliest' = age + RetryAfter
          /\ UNCHANGED <<age, early>>

TimeoutTrial == /\ (phase = "asking" \/ (CancelBackoff /\ phase = "backoff"))
                /\ age >= Timeout
                /\ phase' = "queued"
                /\ UNCHANGED <<age, earliest, early>>

Send == /\ phase = "queued" \/ (phase = "backoff" /\ age >= earliest)
        /\ phase' = "sent"
        /\ early' = (age < earliest)
        /\ UNCHANGED <<age, earliest>>

Next == Tick \/ Answer \/ TimeoutTrial \/ Send \/ (phase = "sent" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
RespectsDelay == ~early
==========================================================================
