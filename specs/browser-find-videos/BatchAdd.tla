-------------------------- MODULE BatchAdd --------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Design
\* A big batch from the Files list. The engine keeps what it was given over a restart.
\* Android closes the app at most twice, so the files of the first batch can be taken up by a second and a third.
\* todo, notes and offer hold pairs of a batch and a file: a file that stands in two batches counts twice.
\* copies: how often the engine took a file. ended: downloads that are over. The engine only refuses a second copy
\* of a link while the first is not over.
\* mine: files this run of the app knows to be in the engine. An add can end there after the app was closed.
\* notes: what is written down as not added yet. It is rewritten only now and then.
\* offer: what the question after a restart is about, and what its number counts.
VARIABLES phase, run, closes, todo, copies, ended, mine, failed, notes, offer, told
vars == <<phase, run, closes, todo, copies, ended, mine, failed, notes, offer, told>>
Files == {1, 2, 3}
In(f) == copies[f] > 0
FilesOf(P) == {p[2] : p \in P}
Init == /\ phase = "ready" /\ run = 1 /\ closes = 0 /\ todo = {} /\ copies = [f \in Files |-> 0]
        /\ ended = {} /\ mine = {} /\ failed = {} /\ notes = {} /\ offer = {} /\ told = {}
Begin == /\ phase = "ready" /\ phase' = "adding"
         /\ todo' = {run} \X (IF Design = "cap" THEN {1, 2} ELSE Files)
         /\ notes' = IF Design = "noJournal" THEN {} ELSE {run} \X Files
         /\ UNCHANGED <<run, closes, copies, ended, mine, failed, offer, told>>
Add == /\ phase = "adding"
       /\ \E p \in todo :
            /\ todo' = todo \ {p}
            /\ \/ /\ copies' = IF In(p[2]) /\ p[2] \notin ended THEN copies ELSE [copies EXCEPT ![p[2]] = @ + 1]
                  /\ mine' = mine \cup {p[2]} /\ failed' = failed
               \/ failed' = failed \cup {p[2]} /\ UNCHANGED <<copies, mine>>
       /\ UNCHANGED <<phase, run, closes, ended, notes, offer, told>>
End == /\ \E f \in Files \ ended : In(f) /\ ended' = ended \cup {f}
       /\ UNCHANGED <<phase, run, closes, todo, copies, mine, failed, notes, offer, told>>
WriteDown == /\ phase = "adding" /\ Design # "noJournal"
             /\ LET over == IF Design = "dropFailed" THEN mine \cup failed ELSE mine
                IN notes' = {p \in notes : p[1] # run \/ p[2] \notin over}
             /\ notes' # notes
             /\ UNCHANGED <<phase, run, closes, todo, copies, ended, mine, failed, offer, told>>
\* One message with the result, and only then the note is thrown away.
Tell == /\ phase = "adding" /\ todo = {} /\ phase' = "done"
        /\ told' = told \cup failed /\ notes' = {}
        /\ UNCHANGED <<run, closes, todo, copies, ended, mine, failed, offer>>
Close == /\ phase \in {"adding", "waiting", "asked"} /\ closes < 2 /\ phase' = "closed" /\ closes' = closes + 1
         /\ todo' = {} /\ mine' = {} /\ failed' = {} /\ offer' = {}
         /\ UNCHANGED <<run, copies, ended, notes, told>>
\* The engine's list says which files came in after the last note: each download carries the mark of its batch and file.
Start == /\ phase = "closed"
         /\ offer' = {p \in notes : Design = "noLookup" \/ ~In(p[2])}
         /\ phase' = IF offer' = {} THEN "done" ELSE "waiting"
         /\ notes' = IF offer' = {} THEN {} ELSE notes
         /\ UNCHANGED <<run, closes, todo, copies, ended, mine, failed, told>>
\* The question waits while another notice or a sheet is up.
Show == /\ phase = "waiting" /\ phase' = "asked"
        /\ UNCHANGED <<run, closes, todo, copies, ended, mine, failed, notes, offer, told>>
\* The question goes away without a tap.
Forget == /\ phase = "asked" \/ (Design = "timer" /\ phase = "waiting")
          /\ phase' = "done" /\ notes' = {} /\ offer' = {}
          /\ told' = IF phase = "asked" THEN told \cup FilesOf(offer) ELSE told
          /\ UNCHANGED <<run, closes, todo, copies, ended, mine, failed>>
\* The tap. One write puts the new batch in the place of the old one.
AddThem == /\ phase = "asked" /\ phase' = "adding" /\ run' = run + 1
           /\ LET next == {run + 1} \X FilesOf(offer)
              IN /\ todo' = IF Design = "twoNotes" THEN offer ELSE next
                 /\ notes' = IF Design = "twoNotes" THEN notes \cup next ELSE next
           /\ offer' = {}
           /\ UNCHANGED <<closes, copies, ended, mine, failed, told>>
Answer == Forget \/ AddThem
Next == \/ Begin \/ Add \/ End \/ WriteDown \/ Tell \/ Close \/ Start \/ Show \/ Answer
        \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Begin) /\ WF_vars(Add) /\ WF_vars(Tell) /\ WF_vars(Start)
             /\ WF_vars(Show) /\ WF_vars(Answer)
NothingSilent == phase = "done" => \A f \in Files : In(f) \/ f \in told
CountedOnce == /\ Cardinality(offer) = Cardinality(FilesOf(offer))
               /\ \A f \in FilesOf(offer) : ~In(f)
AddedOnce == \A f \in Files : copies[f] <= 1
Settles == <>(phase = "done")
=============================================================================
