---- MODULE Wait ----
EXTENDS Naturals
CONSTANT Design
\* One download, a link or a torrent, whose folder can close: the access to all files is off, or its card is out.
\* access: Android's access is on (or the folder needs none). card: the card is in.
\* row: none, held, asks (the question about files that are there), running, done; error and lost are what no design may reach.
\* made: Maglev has written its file. theirs: a file that is not Maglev's has the name. asked: the person has answered.
\* wrote: Maglev has written into a file that is not its own without asking.
VARIABLES access, card, alive, row, made, theirs, wrote, changes
vars == <<access, card, alive, row, made, theirs, wrote, changes>>
Open == access /\ card
Init == /\ access \in BOOLEAN /\ card \in BOOLEAN /\ alive = TRUE /\ row = "none" /\ made = FALSE /\ theirs = FALSE
        /\ wrote = FALSE /\ changes = 0

\* What the phone and the person do.
Change == changes < 4 /\ changes' = changes + 1
Grant == /\ Change /\ ~access /\ access' = TRUE /\ UNCHANGED <<card, alive, row, made, theirs, wrote>>
\* Android ends the app when it takes the access away.
Revoke == /\ Change /\ access /\ access' = FALSE /\ alive' = FALSE /\ UNCHANGED <<card, row, made, theirs, wrote>>
\* It ends an app that holds a file open on the card, and only then, so Maglev can live through this.
Eject == /\ Change /\ card /\ card' = FALSE /\ alive' \in {alive, FALSE} /\ UNCHANGED <<access, row, made, theirs, wrote>>
Insert == /\ ~card /\ card' = TRUE /\ UNCHANGED <<access, alive, row, made, theirs, wrote, changes>>
Die == /\ Change /\ alive /\ alive' = FALSE /\ UNCHANGED <<access, card, row, made, theirs, wrote>>
\* While the folder is closed to Maglev another app can put a file at the name, also in place of Maglev's own.
Drop == /\ Change /\ ~Open /\ row = "held" /\ theirs' = TRUE /\ UNCHANGED <<access, card, alive, row, made, wrote>>
\* The person says what to do with the files that are there: use them, or save under other names.
Answer == /\ row = "asks" /\ Open /\ alive /\ theirs' = FALSE /\ row' = "running" /\ made' = TRUE
          /\ UNCHANGED <<access, card, alive, wrote, changes>>

\* What Maglev does. A new download looks at its folder before its first write, and so does one that was held.
Begin == IF theirs /\ Design # "blind" THEN row' = "asks" /\ UNCHANGED <<made, wrote>>
         ELSE row' = "running" /\ made' = TRUE /\ wrote' = (wrote \/ theirs)
Add == /\ alive /\ row = "none"
       /\ IF Open THEN Begin
          ELSE row' = (IF Design = "refuse" THEN "lost" ELSE "held") /\ UNCHANGED <<made, wrote>>
       /\ UNCHANGED <<access, card, alive, theirs, changes>>
Closed == IF Design = "fail" THEN "error" ELSE "held"
Write == /\ alive /\ row = "running" /\ row' = (IF Open THEN "done" ELSE Closed)
         /\ UNCHANGED <<access, card, alive, made, theirs, wrote, changes>>
Start == /\ ~alive /\ alive' = TRUE /\ row' = (IF row = "running" /\ ~Open THEN Closed ELSE row)
         /\ UNCHANGED <<access, card, made, theirs, wrote, changes>>
Release == /\ Design # "stay" /\ alive /\ row = "held" /\ Open /\ Begin
           /\ UNCHANGED <<access, card, alive, theirs, changes>>

Work == Add \/ Write \/ Start \/ Release
Next == Grant \/ Revoke \/ Eject \/ Insert \/ Die \/ Drop \/ Answer \/ Work \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

NoLostRow == row # "lost"
NoError == row # "error"
AsksFirst == ~wrote
\* A folder that stays open lets every held download go on by itself.
Returns == <>[]Open => <>[](row # "held")
====
