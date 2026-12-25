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
\* read: every piece is being read again, which throws the saved record of checked pieces away first.
\* rec: that record has a piece of Maglev's file. had: the file had one, whatever became of the record.
\* noted: somebody else's file is on the saved list of files to ask about. tag: a question was open as the wait began.
VARIABLES access, card, alive, row, made, theirs, wrote, changes, gone, again, out, known, look, untrue, read, rec, had, noted, tag
more == <<rec, had, noted, tag>>
new == <<gone, again, out, known, look, untrue, read, more>>
vars == <<access, card, alive, row, made, theirs, wrote, changes, new>>
Open == access /\ card
Init == /\ access \in BOOLEAN /\ card \in BOOLEAN /\ alive = TRUE /\ row = "none" /\ made = FALSE /\ theirs = FALSE
        /\ wrote = FALSE /\ changes = 0 /\ gone = FALSE /\ again = FALSE /\ out = FALSE /\ known = TRUE
        /\ look = "no" /\ untrue = FALSE /\ read = FALSE /\ rec = FALSE /\ had = FALSE /\ noted = FALSE /\ tag = FALSE

\* What the phone and the person do.
Change == changes < 4 /\ changes' = changes + 1
\* A reading that the card left has to begin again.
Left == /\ look' = (IF look = "no" THEN "no" ELSE "moved") /\ read' = FALSE /\ known' = (known /\ ~read)
        /\ UNCHANGED <<gone, again, out, untrue, more>>
Stops == /\ look' = "no" /\ read' = FALSE /\ UNCHANGED <<gone, again, out, known, untrue, more>>
Grant == /\ Change /\ ~access /\ access' = TRUE /\ UNCHANGED <<card, alive, row, made, theirs, wrote, new>>
\* Android ends the app when it takes the access away.
Revoke == /\ Change /\ access /\ access' = FALSE /\ alive' = FALSE /\ Stops /\ UNCHANGED <<card, row, made, theirs, wrote>>
\* It ends an app that holds a file open on the card, and only then, so Maglev can live through this.
Eject == /\ Change /\ card /\ card' = FALSE /\ alive' \in {alive, FALSE} /\ Left /\ UNCHANGED <<access, row, made, theirs, wrote>>
Insert == /\ ~card /\ card' = TRUE /\ UNCHANGED <<access, alive, row, made, theirs, wrote, changes, new>>
Die == /\ Change /\ alive /\ alive' = FALSE /\ Stops /\ UNCHANGED <<access, card, row, made, theirs, wrote>>
\* While the folder is closed to Maglev another app can put a file at the name, also in place of Maglev's own.
Drop == /\ Change /\ ~Open /\ row = "held" /\ theirs' = TRUE /\ gone' = FALSE
        /\ UNCHANGED <<access, card, alive, row, made, wrote, again, out, known, look, untrue, read, more>>
Delete == /\ Change /\ ~Open /\ row = "held" /\ made /\ ~theirs /\ ~gone /\ gone' = TRUE
          /\ UNCHANGED <<access, card, alive, row, made, theirs, wrote, again, out, known, look, untrue, read, more>>
\* The person says what to do with the files that are there: use them, or save under other names.
Answer == /\ row = "asks" /\ Open /\ alive /\ ~out /\ theirs' = FALSE /\ row' = "running" /\ made' = TRUE /\ gone' = FALSE
          /\ rec' = TRUE /\ had' = TRUE
          /\ UNCHANGED <<access, card, alive, wrote, changes, again, out, known, look, untrue, read, noted, tag>>

\* What Maglev does. A new download looks at its folder before its first write, and so does one that was held.
\* A file with no checked piece is no loss: its first write makes it again.
Run == /\ row' = "running" /\ made' = TRUE /\ wrote' = (wrote \/ theirs) /\ again' = (again \/ (gone /\ had)) /\ gone' = FALSE
       /\ rec' \in (IF had /\ ~gone THEN {TRUE} ELSE BOOLEAN) /\ had' = rec'
Ask == row' = "asks" /\ UNCHANGED <<made, wrote, again, gone, rec, had>>
Add == /\ alive /\ row = "none"
       /\ IF Open THEN Run
          ELSE row' = (IF Design = "refuse" THEN "lost" ELSE "held") /\ UNCHANGED <<made, wrote, again, gone, rec, had>>
       /\ UNCHANGED <<access, card, alive, theirs, changes, out, known, look, untrue, read, noted, tag>>
Closed == IF Design = "fail" THEN "error" ELSE "held"
Write == /\ alive /\ row = "running" /\ row' = (IF Open THEN "done" ELSE Closed) /\ known' = Open
         /\ UNCHANGED <<access, card, alive, made, theirs, wrote, changes, gone, again, out, look, untrue, read, more>>
\* With its folder closed at the start a torrent stays outside the session. Loading it reads what it holds.
\* Rejected "tagged": one with an open question keeps it, so nothing says that its folder is closed, and nobody loads it.
Start == /\ ~alive /\ alive' = TRUE /\ tag' = (tag \/ (row = "asks" /\ ~Open /\ Design # "tagged"))
         /\ row' = (IF row = "running" /\ ~Open THEN Closed ELSE IF row = "asks" /\ ~Open /\ Design # "tagged" THEN "held" ELSE row)
         /\ out' = (row \in {"held", "running", "asks"} /\ ~Open)
         /\ known' = TRUE
         /\ UNCHANGED <<access, card, made, theirs, wrote, changes, gone, again, look, untrue, read, rec, had, noted>>
\* Rejected "outside": a torrent outside the session is refused, whoever asks.
Look == /\ Design # "stay" /\ ~(Design = "outside" /\ out) /\ alive /\ row = "held" /\ Open /\ look = "no" /\ look' = "same"
        /\ UNCHANGED <<access, card, alive, row, made, theirs, wrote, changes, gone, again, out, known, untrue, read, more>>
\* A load that the card refuses: it is read-only, or not ready yet. Rejected "giveup": that ends the wait, and Retry asks nothing.
LoadFails == /\ Change /\ alive /\ row = "held" /\ out /\ Open /\ look # "no" /\ look' = "no" /\ row' = (IF Design = "giveup" THEN "failed" ELSE row)
             /\ UNCHANGED <<access, card, alive, made, theirs, wrote, gone, again, out, known, untrue, read, more>>
Retry == /\ alive /\ row = "failed" /\ Open /\ Run /\ out' = FALSE
         /\ UNCHANGED <<access, card, alive, theirs, changes, known, look, untrue, read, noted, tag>>
\* Rejected "past": Retry starts a torrent whose files could not be read again, before anybody was asked.
Past == /\ Design = "past" /\ alive /\ row = "held" /\ ~out /\ ~known /\ Open /\ Run
        /\ UNCHANGED <<access, card, alive, theirs, changes, out, known, look, untrue, read, noted, tag>>
\* Rejected "blind": nothing is looked at. "replace": the saved list is replaced by what the record says when a torrent is
\* loaded. "unmarked": a file with no checked piece before the wait is taken for Maglev's. The design knows Maglev's own file
\* by the size and date it wrote last.
SeesTheirs == CASE Design = "blind" -> FALSE
                [] Design = "replace" -> ~(out /\ noted /\ ~rec)
                [] Design = "unmarked" -> rec \/ noted
                [] OTHER -> TRUE
\* Rejected "remake": a deleted file is made again. "forget": only the record says which files had data, and a reading that
\* was cut off has thrown it away.
SeesGone == CASE Design = "remake" -> FALSE
              [] Design = "forget" -> rec
              [] OTHER -> had
\* Rejected "once": what was seen counts although the folder closed meanwhile, and then every file looked gone.
\* Rejected "unread": after an error nothing is read again, so Maglev's own file counts as somebody else's.
Judge == /\ alive /\ row = "held" /\ look # "no" /\ look' = "no" /\ UNCHANGED <<access, card, alive, theirs, changes>>
         /\ IF Design # "once" /\ (look = "moved" \/ ~Open)
            THEN UNCHANGED <<row, made, wrote, gone, again, out, known, untrue, read, more>>
            ELSE IF ~known /\ ~read /\ Design # "unread" /\ ~(gone /\ SeesGone)
            THEN /\ read' = TRUE /\ rec' = FALSE /\ noted' = (noted \/ (theirs /\ SeesTheirs))
                 /\ UNCHANGED <<row, made, wrote, gone, again, out, known, untrue, had, tag>>
            ELSE LET own == made /\ ~theirs /\ ~gone
                     wrong == own /\ (look = "moved" \/ (~known /\ ~read))
                 IN /\ untrue' = (untrue \/ (wrong /\ ~tag)) /\ out' = FALSE /\ known' = TRUE
                    /\ read' = FALSE /\ noted' = FALSE /\ tag' = FALSE
                    /\ IF tag \/ wrong \/ (theirs /\ SeesTheirs) \/ (gone /\ SeesGone) THEN Ask ELSE Run

Work == Add \/ Write \/ Start \/ Look \/ Judge
Next == Grant \/ Revoke \/ Eject \/ Insert \/ Die \/ Drop \/ Delete \/ Answer \/ LoadFails \/ Retry \/ Past \/ Work \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

NoLostRow == row # "lost"
NoError == row # "error"
AsksFirst == ~wrote
NeverMadeAgain == ~again
NoFalseQuestion == ~untrue
\* A folder that stays open lets every held download go on by itself, or shows its question.
Returns == <>[]Open => <>[](row # "held" /\ ~out)
====
