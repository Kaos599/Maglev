---- MODULE Wait ----
EXTENDS Naturals
CONSTANT Design
\* One download, a link or a torrent, whose folder can close: the access to all files is off, or its card is out.
\* access: Android's access is on (or the folder needs none). card: the card is in.
\* row: none, held, asks (the question about files that are there), running, done; error and lost are what no design may reach.
\* made: Maglev has written its file. theirs: a file that is not Maglev's has the name. asked: the person has answered.
\* wrote: Maglev has written into a file that is not its own without asking.
\* gone: the person has deleted Maglev's file. again: Maglev has made it again without asking.
\* out: a torrent that could not load at the start waits outside the session. known: Maglev knows what it holds; an error forgets it.
\* look: files are being looked at: no, same (the folder was open all the time) or moved. untrue: a question about nothing.
VARIABLES access, card, alive, row, made, theirs, wrote, changes, gone, again, out, known, look, untrue
new == <<gone, again, out, known, look, untrue>>
vars == <<access, card, alive, row, made, theirs, wrote, changes, new>>
Open == access /\ card
Init == /\ access \in BOOLEAN /\ card \in BOOLEAN /\ alive = TRUE /\ row = "none" /\ made = FALSE /\ theirs = FALSE
        /\ wrote = FALSE /\ changes = 0 /\ gone = FALSE /\ again = FALSE /\ out = FALSE /\ known = TRUE
        /\ look = "no" /\ untrue = FALSE

\* What the phone and the person do.
Change == changes < 4 /\ changes' = changes + 1
Left == /\ look' = (IF look = "no" THEN "no" ELSE "moved") /\ UNCHANGED <<gone, again, out, known, untrue>>
Stops == /\ look' = "no" /\ UNCHANGED <<gone, again, out, known, untrue>>
Grant == /\ Change /\ ~access /\ access' = TRUE /\ UNCHANGED <<card, alive, row, made, theirs, wrote, new>>
\* Android ends the app when it takes the access away.
Revoke == /\ Change /\ access /\ access' = FALSE /\ alive' = FALSE /\ Stops /\ UNCHANGED <<card, row, made, theirs, wrote>>
\* It ends an app that holds a file open on the card, and only then, so Maglev can live through this.
Eject == /\ Change /\ card /\ card' = FALSE /\ alive' \in {alive, FALSE} /\ Left /\ UNCHANGED <<access, row, made, theirs, wrote>>
Insert == /\ ~card /\ card' = TRUE /\ UNCHANGED <<access, alive, row, made, theirs, wrote, changes, new>>
Die == /\ Change /\ alive /\ alive' = FALSE /\ Stops /\ UNCHANGED <<access, card, row, made, theirs, wrote>>
\* While the folder is closed to Maglev another app can put a file at the name, also in place of Maglev's own.
Drop == /\ Change /\ ~Open /\ row = "held" /\ theirs' = TRUE /\ gone' = FALSE
        /\ UNCHANGED <<access, card, alive, row, made, wrote, again, out, known, look, untrue>>
Delete == /\ Change /\ ~Open /\ row = "held" /\ made /\ ~theirs /\ ~gone /\ gone' = TRUE
          /\ UNCHANGED <<access, card, alive, row, made, theirs, wrote, again, out, known, look, untrue>>
\* The person says what to do with the files that are there: use them, or save under other names.
Answer == /\ row = "asks" /\ Open /\ alive /\ theirs' = FALSE /\ row' = "running" /\ made' = TRUE /\ gone' = FALSE
          /\ UNCHANGED <<access, card, alive, wrote, changes, again, out, known, look, untrue>>

\* What Maglev does. A new download looks at its folder before its first write, and so does one that was held.
Run == row' = "running" /\ made' = TRUE /\ wrote' = (wrote \/ theirs) /\ again' = (again \/ gone) /\ gone' = FALSE
Ask == row' = "asks" /\ UNCHANGED <<made, wrote, again, gone>>
Add == /\ alive /\ row = "none"
       /\ IF Open THEN Run
          ELSE row' = (IF Design = "refuse" THEN "lost" ELSE "held") /\ UNCHANGED <<made, wrote, again, gone>>
       /\ UNCHANGED <<access, card, alive, theirs, changes, out, known, look, untrue>>
Closed == IF Design = "fail" THEN "error" ELSE "held"
Write == /\ alive /\ row = "running" /\ row' = (IF Open THEN "done" ELSE Closed) /\ known' = Open
         /\ UNCHANGED <<access, card, alive, made, theirs, wrote, changes, gone, again, out, look, untrue>>
\* With its folder closed at the start a torrent stays outside the session. Loading it reads what it holds.
Start == /\ ~alive /\ alive' = TRUE /\ row' = (IF row = "running" /\ ~Open THEN Closed ELSE row)
         /\ out' = (row \in {"held", "running"} /\ ~Open) /\ known' = TRUE
         /\ UNCHANGED <<access, card, made, theirs, wrote, changes, gone, again, look, untrue>>
\* Rejected "outside": a torrent outside the session is refused, whoever asks.
Look == /\ Design # "stay" /\ ~(Design = "outside" /\ out) /\ alive /\ row = "held" /\ Open /\ look = "no" /\ look' = "same"
        /\ UNCHANGED <<access, card, alive, row, made, theirs, wrote, changes, gone, again, out, known, untrue>>
\* Rejected "once": what was seen counts although the folder closed meanwhile, and then every file looked gone.
\* Rejected "unread": after an error nothing is read again, so Maglev's own file counts as somebody else's.
\* Rejected "remake": a file that was deleted is made again.
Judge == /\ alive /\ row = "held" /\ look # "no" /\ look' = "no" /\ UNCHANGED <<access, card, alive, theirs, changes>>
         /\ IF Design # "once" /\ (look = "moved" \/ ~Open)
            THEN UNCHANGED <<row, made, wrote, gone, again, out, known, untrue>>
            ELSE IF ~known /\ Design # "unread"
            THEN known' = TRUE /\ UNCHANGED <<row, made, wrote, gone, again, out, untrue>>
            ELSE LET own == made /\ ~theirs /\ ~gone
                     wrong == own /\ (look = "moved" \/ ~known)
                 IN /\ untrue' = (untrue \/ wrong) /\ out' = FALSE /\ known' = TRUE
                    /\ IF wrong \/ (theirs /\ Design # "blind") \/ (gone /\ Design # "remake") THEN Ask ELSE Run

Work == Add \/ Write \/ Start \/ Look \/ Judge
Next == Grant \/ Revoke \/ Eject \/ Insert \/ Die \/ Drop \/ Delete \/ Answer \/ Work \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

NoLostRow == row # "lost"
NoError == row # "error"
AsksFirst == ~wrote
NeverMadeAgain == ~again
NoFalseQuestion == ~untrue
\* A folder that stays open lets every held download go on by itself.
Returns == <>[]Open => <>[](row # "held")
====
