----------------------------- MODULE MediaLab -----------------------------
EXTENDS Naturals

Providers == {"youtube", "soundcloud", "bilibili"}
Requests == (1..2) \X Providers
VARIABLES serial, current, submitted, pending, valid, shown, failed, tapped, opened
vars == <<serial, current, submitted, pending, valid, shown, failed, tapped, opened>>

Init == /\ serial = 0 /\ current = {}
        /\ submitted = {} /\ pending = {}
        /\ valid = {} /\ shown = {} /\ failed = {}
        /\ tapped = {} /\ opened = {}

\* Only the submit button or keyboard action supplies a nonempty query and provider selection.
Submit == /\ serial < 2
          /\ serial' = serial + 1
          /\ \E selected \in SUBSET Providers :
               /\ selected # {}
               /\ current' = {serial + 1} \X selected
          /\ submitted' = submitted \cup current'
          /\ pending' = pending \cup current'
          /\ shown' = {} /\ failed' = {}
          /\ UNCHANGED <<valid, tapped, opened>>

\* Stop, edit, change sources, blur or unmount. A cancelled native request can still answer.
Invalidate == /\ current # {}
              /\ current' = {} /\ shown' = {} /\ failed' = {}
              /\ UNCHANGED <<serial, submitted, pending, valid, tapped, opened>>

Reply(r, ok) ==
    /\ r \in pending
    /\ pending' = pending \ {r}
    /\ valid' = IF ok THEN valid \cup {r} ELSE valid
    /\ shown' = IF ok /\ r \in current THEN shown \cup {r} ELSE shown
    /\ failed' = IF ~ok /\ r \in current THEN failed \cup {r} ELSE failed
    /\ UNCHANGED <<serial, current, submitted, tapped, opened>>

Add(r) == /\ r \in shown
          /\ tapped' = tapped \cup {r}
          /\ opened' = opened \cup {r}
          /\ UNCHANGED <<serial, current, submitted, pending, valid, shown, failed>>

Next == Submit \/ Invalidate
        \/ (\E r \in Requests : Add(r) \/ (\E ok \in BOOLEAN : Reply(r, ok)))
        \/ (current = {} /\ pending = {} /\ serial = 2 /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars

TypeOK == /\ serial \in 0..2
          /\ \A s \in {current, submitted, pending, valid, shown, failed, tapped, opened} :
                s \subseteq Requests
ExplicitSearch == (pending \cup valid \cup current) \subseteq submitted
CurrentOnly == (shown \cup failed) \subseteq current
KeepSuccesses == shown = (current \cap valid)
FailuresAreLocal == failed = current \ (pending \cup valid)
ExplicitAdd == opened = tapped /\ opened \subseteq valid
=============================================================================
