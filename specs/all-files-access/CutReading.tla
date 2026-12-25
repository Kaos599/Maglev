---- MODULE CutReading ----
EXTENDS Naturals
CONSTANT Design
\* A torrent on a card that waited for it. Before it may go on, every piece is read again and the files are judged. The card
\* can leave during that, another drive can come or go, and Android can end Maglev. What the files are is in Wait.tla.
\* row: waits (its card is out, and the person is told so), begins (what must outlive the reading is saved), reading, read
\* (to the end, not judged yet), again (to be read anew, and nobody is told anything) or done.
\* stays, others: how often this card, and any other drive, came or went. began: the mark of the card as the reading began;
\* only in memory, and 0 is unknown. good: the card was in for the whole reading.
\* rec: the saved record of checked pieces. had: the saved list of the files it had. A reading deletes rec first.
\* told: the person was told that a card is missing which is in. wasted: a good reading was thrown away. untrue: the files
\* were judged by a reading that the card had left.
VARIABLES card, stays, others, alive, row, began, good, rec, had, changes, told, wasted, untrue
marks == <<card, stays, others>>
vars == <<marks, alive, row, began, good, rec, had, changes, told, wasted, untrue>>
Init == /\ card = TRUE /\ stays = 0 /\ others = 0 /\ alive = TRUE /\ row = "waits" /\ began = 0 /\ good = FALSE
        /\ rec = TRUE /\ had = FALSE /\ changes = 0 /\ told = FALSE /\ wasted = FALSE /\ untrue = FALSE
\* How a stay of the card is told from the next one. Rejected "anydrive": by what comes and goes beside it. Rejected
\* "device": by its device number alone, which the next stay can get again.
Mark == 1 + (IF Design = "device" THEN 0 ELSE stays) + (IF Design = "anydrive" THEN others ELSE 0)

\* What the phone and the person do.
Change == changes < 4 /\ changes' = changes + 1
Eject == /\ Change /\ card /\ card' = FALSE /\ stays' = stays + 1 /\ good' = FALSE
         /\ UNCHANGED <<others, alive, row, began, rec, had, told, wasted, untrue>>
Insert == /\ ~card /\ card' = TRUE /\ stays' = stays + 1
          /\ UNCHANGED <<others, alive, row, began, good, rec, had, changes, told, wasted, untrue>>
Other == Change /\ others' = others + 1 /\ UNCHANGED <<card, stays, alive, row, began, good, rec, had, told, wasted, untrue>>
Die == /\ Change /\ alive /\ alive' = FALSE /\ began' = 0
       /\ UNCHANGED <<marks, row, good, rec, had, told, wasted, untrue>>

\* What Maglev does. Rejected "late": the record is deleted before the list is saved.
LetGo == /\ alive /\ card /\ row \in {"waits", "again"} /\ row' = "begins" /\ had' = (had \/ (rec /\ Design # "late"))
         /\ rec' = (rec /\ Design # "late") /\ UNCHANGED <<marks, alive, began, good, changes, told, wasted, untrue>>
Read == /\ alive /\ row = "begins" /\ row' = (IF card THEN "reading" ELSE "again") /\ rec' = (rec /\ ~card) /\ had' = TRUE
        /\ began' = (IF card THEN Mark ELSE 0) /\ good' = card /\ UNCHANGED <<marks, alive, changes, told, wasted, untrue>>
Ends == /\ alive /\ row = "reading" /\ row' = "read" /\ rec' = TRUE
        /\ UNCHANGED <<marks, alive, began, good, had, changes, told, wasted, untrue>>
\* With no record there is nothing to load a torrent by, so loading it reads everything: that is the reading. Rejected
\* "forgets": nobody notes at the start that it has begun.
Start == /\ ~alive /\ alive' = TRUE
         /\ LET reads == row \in {"begins", "reading", "read"} /\ card /\ ~rec
            IN /\ row' = (IF row \in {"waits", "done"} THEN row
                          ELSE IF ~card THEN "waits"
                          ELSE IF reads \/ Design = "forgets" THEN "reading" ELSE "again")
               /\ began' = (IF reads /\ Design # "forgets" THEN Mark ELSE 0)
               /\ good' = reads
         /\ UNCHANGED <<marks, rec, had, changes, told, wasted, untrue>>
\* Every second. A reading that the card left says nothing. Only a card that is out is said to be out.
Look == /\ alive /\ row \in {"reading", "read", "again"}
        /\ LET holds == card /\ began = Mark
               next == IF card /\ Design # "forgets" THEN "again" ELSE "waits"
           IN IF holds
              THEN /\ row' = (IF row = "read" THEN "done" ELSE row) /\ untrue' = (untrue \/ (row = "read" /\ ~good))
                   /\ UNCHANGED <<began, told, wasted>>
              ELSE /\ row' = next /\ began' = 0 /\ told' = (told \/ (card /\ next = "waits"))
                   /\ wasted' = (wasted \/ (good /\ row # "again")) /\ UNCHANGED untrue
        /\ UNCHANGED <<marks, alive, good, rec, had, changes>>

Work == LetGo \/ Read \/ Ends \/ Start \/ Look
Next == Eject \/ Insert \/ Other \/ Die \/ Work \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(LetGo) /\ WF_vars(Read) /\ WF_vars(Ends) /\ WF_vars(Start) /\ WF_vars(Look)

NeverToldWrong == ~told
NeverForNothing == ~wasted
\* Files are judged only by a reading that saw the card the whole time.
JudgedTrue == ~untrue
\* Which files had data is always saved somewhere.
Remembers == rec \/ had
\* With the card in, the torrent goes on by itself.
Returns == <>[]card => <>(row = "done")
====
