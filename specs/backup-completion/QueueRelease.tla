--------------------------- MODULE QueueRelease ---------------------------
CONSTANT Children, Broken
VARIABLES phase, pending, credited, settled, admitted
vars == <<phase, pending, credited, settled, admitted>>

Init ==
    /\ phase = "held"
    /\ pending = {}
    /\ credited = {}
    /\ settled = {}
    /\ admitted = {}

Release ==
    /\ phase = "held"
    /\ phase' = "released"
    /\ pending' = Children
    /\ UNCHANGED <<credited, settled, admitted>>

Attempt(child, outcome) ==
    LET starts == outcome = "started"
        terminal == outcome \in {"started", "unheld-noop", "not-found"}
    IN /\ phase = "released"
       /\ child \in pending
       /\ LET retire == (terminal /\ ~(starts /\ Broken = "repeat")
                                    /\ ~(outcome = "not-found" /\ Broken = "sticky-missing"))
                          \/ (~terminal /\ Broken = "drop-refusal")
          IN pending' = IF retire THEN pending \ {child} ELSE pending
       /\ settled' = IF terminal THEN settled \cup {child} ELSE settled
       /\ admitted' = IF starts THEN admitted \cup {child} ELSE admitted
       /\ credited' = IF starts \/ (Broken = "overcount" /\ ~terminal)
                           \/ (Broken = "credit-noop" /\ outcome = "unheld-noop")
                       THEN credited \cup {child} ELSE credited
       /\ UNCHANGED phase

Missing ==
    /\ phase \in {"held", "released"}
    /\ phase' = "missing"
    /\ pending' = {}
    /\ UNCHANGED <<credited, settled, admitted>>

Next == Release \/ Missing \/ \E child \in Children,
        outcome \in {"started", "held", "failed", "unheld-noop", "not-found"}: Attempt(child, outcome)

Spec == Init /\ [][Next]_vars

CreditAndRetryAreExclusive == pending \cap credited = {}
UncreditedChildrenCanRetry == phase = "released" => pending \cup settled = Children
SettledChildrenAreRetired == pending \cap settled = {}
OnlyAdmissionsCount == credited = admitted
NoCreditTraceAbsent == phase = "released" => settled = credited
=============================================================================
