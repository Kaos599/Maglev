---------------------------- MODULE BackupQueueOwner ----------------------------
EXTENDS FiniteSets

CONSTANTS Queues, Local, Waiting, Failed, Broken
VARIABLES phase, owner, pending, started, released

vars == <<phase, owner, pending, started, released>>
Rows == Queues \cup {Local}
Preexisting == {Waiting, Failed}
OwnedStates == {"paused", "active", "finished", "failed", "gone"}

Init ==
    /\ \E initial \in Preexisting: phase = [r \in Rows |-> IF r = Local THEN initial ELSE "absent"]
    /\ owner = [r \in Rows |-> IF r = Local THEN Local ELSE "none"]
    /\ pending = {}
    /\ started = {}
    /\ released = {}

ResolveDuplicate(q) ==
    /\ q \in Queues
    /\ phase[q] = "absent"
    /\ phase[Local] \in Preexisting
    /\ phase' = [phase EXCEPT ![q] = "duplicate"]
    /\ UNCHANGED <<owner, pending, started, released>>

Add(q) ==
    /\ phase[q] = "absent"
    /\ phase' = [phase EXCEPT ![q] = IF q \in released THEN "active" ELSE "paused"]
    /\ owner' = [owner EXCEPT ![q] = q]
    /\ UNCHANGED <<pending, started, released>>

Release(q) ==
    /\ q \notin released
    /\ released' = released \cup {q}
    /\ pending' = IF owner[q] = q \/ (Broken = "take-duplicate" /\ phase[q] = "duplicate") THEN pending \cup {q} ELSE pending
    /\ UNCHANGED <<phase, owner, started>>

ChildChanges(q) ==
    /\ owner[q] = q
    /\ phase[q] \in {"paused", "active"}
    /\ \E result \in {"failed", "finished", "gone"}:
          phase' = [phase EXCEPT ![q] = result]
    /\ UNCHANGED <<owner, pending, started, released>>

Settle(q) ==
    /\ q \in pending
    /\ IF phase[q] = "paused"
          THEN /\ started' = started \cup {q}
               /\ phase' = [phase EXCEPT ![q] = "active"]
          ELSE UNCHANGED <<phase, started>>
    /\ pending' = pending \ {q}
    /\ UNCHANGED <<owner, released>>

Next == \E q \in Queues: ResolveDuplicate(q) \/ Add(q) \/ Release(q) \/ ChildChanges(q) \/ Settle(q)
Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ phase \in [Rows -> OwnedStates \cup Preexisting \cup {"absent", "duplicate"}]
    /\ owner \in [Rows -> Rows \cup {"none"}]
    /\ pending \subseteq Queues
    /\ started \subseteq Queues
    /\ released \subseteq Queues

OrdinaryRowUntouched == [][owner'[Local] = Local /\ phase'[Local] = phase[Local]]_vars
OnlyOwnChildren == \A q \in pending \cup started: owner[q] = q /\ q \in released
OnlyTransitionsCount == \A q \in started: phase[q] \in {"active", "failed", "finished", "gone"}
=============================================================================
