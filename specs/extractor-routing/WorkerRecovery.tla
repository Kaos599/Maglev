---- MODULE WorkerRecovery ----
CONSTANT Design
VARIABLES phase, child, matchTask
vars == <<phase, child, matchTask>>

Init == /\ phase = "matching" /\ child = TRUE /\ matchTask = TRUE

\* A match may return, time out or be cancelled before retirement is requested.
Stop == /\ phase = "matching" /\ phase' = "draining"
        /\ UNCHANGED <<child, matchTask>>

MatchEnds == /\ matchTask /\ matchTask' = FALSE /\ UNCHANGED <<phase, child>>
ChildExits == /\ phase = "draining" /\ child /\ child' = FALSE /\ UNCHANGED <<phase, matchTask>>

\* A failed close leaves the worker draining. A later attempt can observe both exits.
CheckRetirement ==
    /\ phase = "draining" /\ ~child /\ (~matchTask \/ Design = "processOnly")
    /\ phase' = IF Design = "sticky" THEN "disabled" ELSE "retired"
    /\ UNCHANGED <<child, matchTask>>

ReuseOrSwap == /\ phase = "retired" /\ phase' \in {"restarted", "swapped"}
               /\ UNCHANGED <<child, matchTask>>

Next == Stop \/ MatchEnds \/ ChildExits \/ CheckRetirement \/ ReuseOrSwap
Spec == Init /\ [][Next]_vars /\ WF_vars(CheckRetirement)
SafeToReplace == phase \in {"retired", "restarted", "swapped"} => ~child /\ ~matchTask
NoPermanentDisable == phase # "disabled"
RetryRecovers == (phase = "draining" /\ ~child /\ ~matchTask) ~> (phase \in {"retired", "restarted", "swapped"})
====
