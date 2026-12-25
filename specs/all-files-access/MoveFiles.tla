---- MODULE MoveFiles ----
EXTENDS Naturals
CONSTANT Design
\* The person moves a torrent of two files to another folder. The first can be renamed. The second has to be copied, and its
\* old file is deleted after that. A third file was skipped when the torrent was added, so what has its name is theirs.
\* old1, new1, old2, new2 are the names in the two folders: none, own (a whole file of Maglev's), part (a copy that is not
\* whole yet) or other (a file that is not Maglev's). skip: where the third file is. harm: Maglev wrote over, moved or
\* deleted a file that isn't its own. Android can end Maglev at any step, or a card is pulled out. What is left then is told
\* apart by a note on disk: made says that it names the copy of the second file as it is, which nothing else could prove once
\* the old file is gone. A renamed file looks as it did before, and a half copy is the start of the file beside it.
VARIABLES pc, old1, new1, old2, new2, skip, harm, came, made, stops
vars == <<pc, old1, new1, old2, new2, skip, harm, came, made, stops>>
note == <<made, stops>>
first == <<old1, new1>>
second == <<old2, new2>>
Init == /\ pc = "look" /\ old1 = "own" /\ old2 = "own" /\ new1 \in {"none", "other"} /\ new2 \in {"none", "other"}
        /\ skip = "there" /\ harm = FALSE /\ came = 0 /\ made = FALSE /\ stops = 0

\* Another app, another download or the person puts a file at a free name, at any moment.
TurnsUp == /\ came < 3 /\ came' = came + 1 /\ UNCHANGED <<pc, skip, harm, note>>
           /\ \/ old1 = "none" /\ old1' = "other" /\ UNCHANGED <<new1, second>>
              \/ new1 = "none" /\ new1' = "other" /\ UNCHANGED <<old1, second>>
              \/ old2 = "none" /\ old2' = "other" /\ UNCHANGED <<new2, first>>
              \/ new2 = "none" /\ new2' = "other" /\ UNCHANGED <<old2, first>>

\* The look before the move, which the person is told about at once.
Look == /\ pc = "look" /\ pc' = (IF new1 = "none" /\ new2 = "none" THEN "rename" ELSE "refused")
        /\ UNCHANGED <<first, second, skip, harm, came, note>>
\* A rename that never replaces. After a stop it can be done already.
Rename == /\ pc = "rename"
          /\ IF new1 = "own"
             THEN /\ pc' = "copy" /\ UNCHANGED <<first, skip, harm>>
             ELSE IF new1 = "none" \/ Design = "overwrites"
             THEN /\ harm' = (harm \/ new1 = "other") /\ new1' = "own" /\ old1' = "none" /\ pc' = "copy"
                  /\ skip' = (IF Design = "takes" THEN "moved" ELSE skip)
             ELSE /\ pc' = (IF new2 = "own" /\ made THEN "back2" ELSE "failed") /\ UNCHANGED <<first, skip, harm>>
          /\ UNCHANGED <<second, came, note>>
\* The copy starts with a file that is new.
Create == /\ pc = "copy"
          /\ IF new2 = "own" /\ made
             THEN pc' = "switch" /\ UNCHANGED <<harm, new2, made>>
             ELSE IF new2 = "none" \/ Design = "overwrites"
             THEN harm' = (harm \/ new2 = "other") /\ new2' = "part" /\ pc' = "fill" /\ made' = FALSE
             ELSE IF Design = "deletes"
                  THEN harm' = TRUE /\ new2' = "none" /\ pc' = "back1" /\ UNCHANGED made
                  ELSE pc' = "back1" /\ UNCHANGED <<harm, new2, made>>
          /\ UNCHANGED <<first, old2, skip, came, stops>>
Fill == /\ pc = "fill" /\ new2' = "own" /\ pc' = (IF Design = "late" THEN "free" ELSE "note")
        /\ UNCHANGED <<first, old2, skip, harm, came, note>>
\* The copy is on the storage, and the note says what it looks like.
Note == /\ pc = "note" /\ made' = TRUE /\ pc' = (IF Design = "late" THEN "switch" ELSE "free")
        /\ UNCHANGED <<first, second, skip, harm, came, stops>>
\* The old file is still the one that was read.
Free == /\ pc = "free" /\ old2' = "none" /\ pc' = (IF Design = "late" THEN "note" ELSE "switch")
        /\ UNCHANGED <<first, new2, skip, harm, came, note>>
\* The torrent is added at the new folder, and the note goes.
Switch == /\ pc = "switch" /\ pc' = "done" /\ UNCHANGED <<first, second, skip, harm, came, note>>

\* No room, a card that is out, a refusal: the copy that was made goes, and what was moved goes back.
CopyFails == /\ pc \in {"fill", "note", "free"} /\ old2 = "own" /\ new2' = "none" /\ pc' = "back1"
             /\ UNCHANGED <<first, old2, skip, harm, came, note>>
SwitchFails == /\ pc = "switch" /\ pc' = "back2" /\ UNCHANGED <<first, second, skip, harm, came, note>>
\* Back the same way: never over a file. One that can't go back stays whole in the new folder.
Back2 == /\ pc = "back2"
         /\ IF old2 = "none" \/ Design = "rolls"
            THEN harm' = (harm \/ old2 = "other") /\ old2' = "part" /\ pc' = "fill back"
            ELSE pc' = "back1" /\ UNCHANGED <<old2, harm>>
         /\ UNCHANGED <<first, new2, skip, came, note>>
FillBack == /\ pc = "fill back" /\ old2' = "own" /\ pc' = "free back" /\ UNCHANGED <<first, new2, skip, harm, came, note>>
FreeBack == /\ pc = "free back" /\ new2' = "none" /\ pc' = "back1" /\ UNCHANGED <<first, old2, skip, harm, came, note>>
Back1 == /\ pc = "back1" /\ pc' = "failed"
         /\ IF new1 = "own" /\ (old1 = "none" \/ Design = "rolls")
            THEN harm' = (harm \/ old1 = "other") /\ old1' = "own" /\ new1' = "none"
            ELSE UNCHANGED <<first, harm>>
         /\ UNCHANGED <<second, skip, came, note>>

\* Maglev ends in the middle.
Stop == /\ pc \in {"rename", "copy", "fill", "note", "free", "switch", "back2", "fill back", "free back", "back1", "failed"}
        /\ stops < 2 /\ stops' = stops + 1 /\ pc' = "off" /\ UNCHANGED <<first, second, skip, harm, came, made>>
\* The next start, before the torrent is loaded. A half copy goes while the file it was made from is whole. Of two whole ones
\* the old one goes, once the note has the new one. Then the move goes on. Without a note the torrent has its old folder, and
\* the person moves it again.
PickUp == /\ pc = "off"
          /\ IF Design = "forgets"
             THEN pc' = "look" /\ UNCHANGED <<second, harm, made>>
             ELSE /\ pc' = "rename"
                  /\ harm' = (harm \/ (Design = "trusts" /\ (new1 = "other" \/ new2 = "other")))
                  /\ new2' = (IF new2 = "part" THEN "none" ELSE new2)
                  /\ old2' = (IF old2 = "part" \/ (old2 = "own" /\ new2 = "own") THEN "none" ELSE old2)
                  /\ made' = (made \/ (old2 = "own" /\ new2 = "own"))
          /\ UNCHANGED <<first, skip, came, stops>>
\* The torrent goes on at its old folder. A file there that isn't its own doesn't match, and it would download over it, so
\* it only reads there then.
GoesOn == /\ pc = "failed" /\ pc' = "stayed"
          /\ harm' = (harm \/ (Design = "writes" /\ (old1 = "other" \/ old2 = "other")))
          /\ UNCHANGED <<first, second, skip, came, note>>

Work == Look \/ Rename \/ Create \/ Fill \/ Note \/ Free \/ Switch \/ CopyFails \/ SwitchFails \/ Back2 \/ FillBack \/ FreeBack
        \/ Back1 \/ GoesOn \/ PickUp
Next == TurnsUp \/ Stop \/ Work \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

TheirsStay == ~harm /\ skip = "there"
OneWhole == (old1 = "own" \/ new1 = "own") /\ (old2 = "own" \/ new2 = "own")
\* A move that ended well has both files in the new folder.
Ended == pc = "done" => (new1 = "own" /\ new2 = "own")
\* However it ended, and however often it was cut off, the files are in one folder, unless another file has a name by now.
Together == (pc \in {"done", "stayed", "refused"} /\ came = 0) => ((old1 = "own" /\ old2 = "own") \/ (new1 = "own" /\ new2 = "own"))
Ends == <>[](pc \in {"done", "stayed", "refused"})
====
