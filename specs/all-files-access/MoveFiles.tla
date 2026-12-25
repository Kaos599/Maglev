---- MODULE MoveFiles ----
EXTENDS Naturals
CONSTANT Design
\* The person moves a torrent of two files to another folder. The first can be renamed. The second has to be copied, and its
\* old file is deleted after that. A third file was skipped when the torrent was added, so what has its name is theirs.
\* old1, new1, old2, new2 are the names in the two folders: none, own (a whole file of Maglev's), part (a copy that is not
\* whole yet) or other (a file that is not Maglev's). skip: where the third file is. harm: Maglev wrote over, moved or
\* deleted a file that isn't its own.
VARIABLES pc, old1, new1, old2, new2, skip, harm, came
vars == <<pc, old1, new1, old2, new2, skip, harm, came>>
first == <<old1, new1>>
second == <<old2, new2>>
Init == /\ pc = "look" /\ old1 = "own" /\ old2 = "own" /\ new1 \in {"none", "other"} /\ new2 \in {"none", "other"}
        /\ skip = "there" /\ harm = FALSE /\ came = 0

\* Another app, another download or the person puts a file at a free name, at any moment.
TurnsUp == /\ came < 3 /\ came' = came + 1 /\ UNCHANGED <<pc, skip, harm>>
           /\ \/ old1 = "none" /\ old1' = "other" /\ UNCHANGED <<new1, second>>
              \/ new1 = "none" /\ new1' = "other" /\ UNCHANGED <<old1, second>>
              \/ old2 = "none" /\ old2' = "other" /\ UNCHANGED <<new2, first>>
              \/ new2 = "none" /\ new2' = "other" /\ UNCHANGED <<old2, first>>

\* The look before the move, which the person is told about at once.
Look == /\ pc = "look" /\ pc' = (IF new1 = "none" /\ new2 = "none" THEN "rename" ELSE "refused")
        /\ UNCHANGED <<first, second, skip, harm, came>>
\* A rename that never replaces.
Rename == /\ pc = "rename"
          /\ IF new1 = "none" \/ Design = "overwrites"
             THEN /\ harm' = (harm \/ new1 = "other") /\ new1' = "own" /\ old1' = "none" /\ pc' = "copy"
                  /\ skip' = (IF Design = "takes" THEN "moved" ELSE skip)
             ELSE /\ pc' = "failed" /\ UNCHANGED <<first, skip, harm>>
          /\ UNCHANGED <<second, came>>
\* The copy starts with a file that is new.
Create == /\ pc = "copy"
          /\ IF new2 = "none" \/ Design = "overwrites"
             THEN harm' = (harm \/ new2 = "other") /\ new2' = "part" /\ pc' = "fill"
             ELSE IF Design = "deletes"
                  THEN harm' = TRUE /\ new2' = "none" /\ pc' = "back1"
                  ELSE pc' = "back1" /\ UNCHANGED <<harm, new2>>
          /\ UNCHANGED <<first, old2, skip, came>>
Fill == /\ pc = "fill" /\ new2' = "own" /\ pc' = "free" /\ UNCHANGED <<first, old2, skip, harm, came>>
\* The copy is on the storage and the old file is still the one that was read.
Free == /\ pc = "free" /\ old2' = "none" /\ pc' = "switch" /\ UNCHANGED <<first, new2, skip, harm, came>>
\* The torrent is added at the new folder.
Switch == /\ pc = "switch" /\ pc' = "done" /\ UNCHANGED <<first, second, skip, harm, came>>

\* No room, a card that is out, a refusal: the copy that was made goes, and what was moved goes back.
CopyFails == /\ pc \in {"fill", "free"} /\ new2' = "none" /\ pc' = "back1"
             /\ UNCHANGED <<first, old2, skip, harm, came>>
SwitchFails == /\ pc = "switch" /\ pc' = "back2" /\ UNCHANGED <<first, second, skip, harm, came>>
\* Back the same way, one step here: never over a file. One that can't go back stays whole in the new folder.
Back2 == /\ pc = "back2" /\ pc' = "back1"
         /\ IF old2 = "none" \/ Design = "rolls"
            THEN harm' = (harm \/ old2 = "other") /\ old2' = "own" /\ new2' = "none"
            ELSE UNCHANGED <<second, harm>>
         /\ UNCHANGED <<first, skip, came>>
Back1 == /\ pc = "back1" /\ pc' = "failed"
         /\ IF old1 = "none" \/ Design = "rolls"
            THEN harm' = (harm \/ old1 = "other") /\ old1' = "own" /\ new1' = "none"
            ELSE UNCHANGED <<first, harm>>
         /\ UNCHANGED <<second, skip, came>>
\* The torrent goes on at its old folder. A file there that isn't its own doesn't match, and it would download over it, so
\* it only reads there then.
GoesOn == /\ pc = "failed" /\ pc' = "stayed"
          /\ harm' = (harm \/ (Design = "writes" /\ (old1 = "other" \/ old2 = "other")))
          /\ UNCHANGED <<first, second, skip, came>>

Work == Look \/ Rename \/ Create \/ Fill \/ Free \/ Switch \/ CopyFails \/ SwitchFails \/ Back2 \/ Back1 \/ GoesOn
Next == TurnsUp \/ Work \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

TheirsStay == ~harm /\ skip = "there"
OneWhole == (old1 = "own" \/ new1 = "own") /\ (old2 = "own" \/ new2 = "own")
\* A move that ended well has both files in the new folder.
Ended == pc = "done" => (new1 = "own" /\ new2 = "own")
Ends == <>[](pc \in {"done", "stayed", "refused"})
====
