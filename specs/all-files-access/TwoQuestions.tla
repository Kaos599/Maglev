---- MODULE TwoQuestions ----
CONSTANT Design
\* One torrent whose card was out. Meanwhile the person deleted a film of it (gone), and a file that is not Maglev's came to
\* the name of another one (other). Each needs an answer of its own.
\* health: wait, missing, mismatch or none. lost and gate: the saved lists of files that are gone and of files to judge.
\* read: the files were read since the card is back. tapped: somebody said once that the hold is over.
\* again: Maglev made the film again without asking. wrote: it wrote into the other file without asking.
VARIABLES gone, other, health, lost, gate, read, tapped, again, wrote
vars == <<gone, other, health, lost, gate, read, tapped, again, wrote>>
Init == /\ gone \in BOOLEAN /\ other \in BOOLEAN /\ health = "wait" /\ lost = FALSE /\ gate = FALSE /\ read = FALSE
        /\ tapped = FALSE /\ again = FALSE /\ wrote = FALSE

\* The card is back. Loaded anew, a torrent is read at once without the film. In the session the reading follows the answer.
\* Rejected "skips": with a film gone nobody looks for files that are not Maglev's.
LetGo == /\ health = "wait" /\ lost' = gone /\ gate' = (gate \/ (other /\ ~(Design = "skips" /\ gone)))
         /\ health' = (IF gone THEN "missing" ELSE "none") /\ read' \in (IF gone /\ Design # "skips" THEN BOOLEAN ELSE {TRUE})
         /\ UNCHANGED <<gone, other, tapped, again, wrote>>
Judge == /\ gate /\ read /\ health \in {"none", "missing"} /\ gate' = FALSE /\ health' = "mismatch"
         /\ UNCHANGED <<gone, other, lost, read, tapped, again, wrote>>
\* The film was answered for, and the other files are read now.
ReadNext == health = "none" /\ ~read /\ health' = "wait" /\ UNCHANGED <<gone, other, lost, gate, read, tapped, again, wrote>>
Film == /\ health = "missing" /\ health' = "none" /\ gone' = FALSE /\ lost' = FALSE
        /\ UNCHANGED <<other, gate, read, tapped, again, wrote>>
\* Rejected "forgets": this answer lets the torrent go, though the film is still to be asked about.
Other == /\ health = "mismatch" /\ other' = FALSE /\ health' = (IF lost /\ Design # "forgets" THEN "missing" ELSE "none")
         /\ UNCHANGED <<gone, lost, gate, read, tapped, again, wrote>>
\* The hold is said to be over, as after every card that is back. Rejected "clears": that also takes a question away.
Clear == /\ ~tapped /\ tapped' = TRUE /\ health = "missing" /\ health' = (IF Design = "clears" THEN "none" ELSE health)
         /\ UNCHANGED <<gone, other, lost, gate, read, again, wrote>>
\* Maglev starts again, and looks for files that are gone. Rejected "covers": that question takes the place of the open one.
Start == /\ health = "mismatch" /\ lost /\ Design = "covers" /\ health' = "missing"
         /\ UNCHANGED <<gone, other, lost, gate, read, tapped, again, wrote>>
Run == /\ health = "none" /\ read /\ ~gate /\ again' = (again \/ gone) /\ wrote' = (wrote \/ other)
       /\ UNCHANGED <<gone, other, health, lost, gate, read, tapped>>

Work == LetGo \/ Judge \/ ReadNext \/ Film \/ Other \/ Run
Next == Work \/ Clear \/ Start \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

NeverMadeAgain == ~again
AsksFirst == ~wrote
\* Once each question has its answer, the torrent runs.
Runs == <>(health = "none" /\ read /\ ~gate)
====
