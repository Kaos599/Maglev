---------------------------- MODULE ExtRecipe ----------------------------
EXTENDS Naturals

CONSTANT DESIGN
VARIABLES stored, running, trusted
vars == <<stored, running, trusted>>

\* Two serials, each of which can carry a different complete recipe.
Modes == {"default", "a", "b"}
Empty == [serial |-> 0, mode |-> "default"]
Init == /\ stored = Empty /\ running = Empty /\ trusted = Empty

\* Check signatures, monotonically increasing serials, schema and storage
\* success before replacing the applied file. One invalid recipe is dropped.
Receive(n, field, verified, saved) ==
    LET applies == (verified /\ saved /\ n > stored.serial)
        candidate == [serial |-> n, mode |-> IF field \in Modes THEN field ELSE "default"]
    IN /\ stored' = IF applies THEN candidate ELSE stored
       /\ running' = IF DESIGN = "early" THEN candidate ELSE stored'
       /\ trusted' = IF verified /\ saved /\ n > trusted.serial THEN candidate ELSE trusted

Restart == /\ running' = stored /\ UNCHANGED <<stored, trusted>>

Next == \/ \E n \in 1..2, field \in Modes \cup {"invalid"}, verified, saved \in BOOLEAN :
                Receive(n, field, verified, saved)
        \/ Restart

TypeOK == /\ stored \in [serial : 0..2, mode : Modes]
          /\ running \in [serial : 0..2, mode : Modes]
OnlyCommitted == running = trusted
Spec == Init /\ [][Next]_vars
=============================================================================
