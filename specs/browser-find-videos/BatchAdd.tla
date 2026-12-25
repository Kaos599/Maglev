-------------------------- MODULE BatchAdd --------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Design
\* A big batch from the Files list. The engine keeps what it was given over a restart.
\* journal: files written down as not added yet. It is rewritten only now and then.
VARIABLES phase, todo, engine, failed, journal, told
vars == <<phase, todo, engine, failed, journal, told>>
Files == {1, 2, 3}
Init == /\ phase = "ready" /\ todo = {} /\ engine = {} /\ failed = {}
        /\ journal = {} /\ told = {}
Begin == /\ phase = "ready" /\ phase' = "adding"
         /\ todo' = IF Design = "cap" THEN {1, 2} ELSE Files
         /\ journal' = IF Design = "noJournal" THEN {} ELSE Files
         /\ UNCHANGED <<engine, failed, told>>
Add == /\ phase = "adding"
       /\ \E f \in todo :
            /\ todo' = todo \ {f}
            /\ \/ engine' = engine \cup {f} /\ failed' = failed
               \/ failed' = failed \cup {f} /\ engine' = engine
       /\ UNCHANGED <<phase, journal, told>>
WriteDown == /\ phase = "adding" /\ Design # "noJournal"
             /\ journal' = IF Design = "dropFailed" THEN todo ELSE Files \ engine
             /\ journal' # journal
             /\ UNCHANGED <<phase, todo, engine, failed, told>>
\* One message with the result, and only then the note is thrown away.
Tell == /\ phase = "adding" /\ todo = {} /\ phase' = "done"
        /\ told' = failed /\ journal' = {}
        /\ UNCHANGED <<todo, engine, failed>>
Close == /\ phase = "adding" /\ phase' = "closed"
         /\ UNCHANGED <<todo, engine, failed, journal, told>>
Start == /\ phase = "closed" /\ phase' = "done" /\ told' = journal /\ journal' = {}
         /\ UNCHANGED <<todo, engine, failed>>
Next == Begin \/ Add \/ WriteDown \/ Tell \/ Close \/ Start \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Begin) /\ WF_vars(Add) /\ WF_vars(Tell) /\ WF_vars(Start)
NothingSilent == phase = "done" => Files \subseteq (engine \cup told)
Settles == <>(phase = "done")
=============================================================================
