--------------------------- MODULE AllFiles ---------------------------
EXTENDS Integers
CONSTANT Design
\* One download into a picked folder that Android lets Maglev write by path only with access to all files.
\* work is the copy in Maglev's own folder, saved is the one in the picked folder: 0 nothing, 1 a part, 2 whole, 3 changed
\* by the person. mode is the folder in the engine's saved row. read: every piece of the saved file was just read back; it
\* is known only while Maglev runs. note is on disk: this torrent moves on, and its first copy may still be there.
\* given: the person changed or deleted the only copy left, which is theirs to do.
VARIABLES access, card, alive, mode, born, phase, was, work, saved, checked, whole, restarted, changes, read, note, given
vars == <<access, card, alive, mode, born, phase, was, work, saved, checked, whole, restarted, changes, read, note, given>>
outside == <<access, card, changes, given>>
moving == <<read, note>>
files == <<work, saved, checked, whole, restarted>>
Open == access /\ card

Init == /\ access \in BOOLEAN /\ card = TRUE /\ alive = TRUE /\ mode = "none" /\ born = "none"
        /\ phase = "none" /\ was = "none" /\ work = 0 /\ saved = 0 /\ checked = FALSE
        /\ whole = FALSE /\ restarted = FALSE /\ changes = 0
        /\ read = FALSE /\ note = "none" /\ given = FALSE

Grant == /\ ~access /\ changes < 4 /\ access' = TRUE /\ changes' = changes + 1
         /\ UNCHANGED <<card, alive, mode, born, phase, was, files, moving, given>>
\* Android ends an app when it takes the access away, and ends one that holds files on a card being ejected.
Revoke == /\ access /\ changes < 4 /\ access' = FALSE /\ alive' = FALSE /\ changes' = changes + 1
          /\ UNCHANGED <<card, mode, born, phase, was, files, moving, given>>
Eject == /\ card /\ changes < 4 /\ card' = FALSE /\ alive' = FALSE /\ changes' = changes + 1
         /\ UNCHANGED <<access, mode, born, phase, was, files, moving, given>>
Insert == /\ ~card /\ card' = TRUE /\ UNCHANGED <<access, changes, alive, mode, born, phase, was, files, moving, given>>
Die == /\ alive /\ changes < 4 /\ alive' = FALSE /\ changes' = changes + 1
       /\ UNCHANGED <<access, card, mode, born, phase, was, files, moving, given>>

\* The person edits the saved file or deletes it in a file manager.
Touch == /\ checked /\ saved = 2 /\ changes < 4 /\ saved' \in {0, 3} /\ given' = (given \/ work = 0)
         /\ changes' = changes + 1
         /\ UNCHANGED <<access, card, alive, mode, born, phase, was, work, checked, whole, restarted, moving>>

Add == /\ alive /\ card /\ mode = "none" /\ phase' = "running"
       /\ mode' = (IF access THEN "direct" ELSE "staged") /\ born' = mode'
       /\ UNCHANGED <<outside, alive, was, files, moving>>
Write == /\ alive /\ phase = "running"
         /\ \/ /\ mode = "direct" /\ Open /\ saved' = saved + 1 /\ UNCHANGED work
               /\ checked' = (saved' = 2) /\ whole' = (saved' = 2)
               /\ phase' = IF saved' = 2 THEN "sharing" ELSE phase
            \/ /\ mode = "staged" /\ work' = work + 1 /\ UNCHANGED <<saved, checked>>
               /\ whole' = (work' = 2) /\ phase' = IF work' = 2 THEN "copying" ELSE phase
         /\ UNCHANGED <<outside, alive, mode, born, was, restarted, moving>>
\* The copy goes through the folder the person picked, so it needs no access to all files.
Copy == /\ alive /\ card /\ phase = "copying" /\ saved < 2 /\ saved' = saved + 1
        /\ UNCHANGED <<outside, alive, mode, born, phase, was, work, checked, whole, restarted, moving>>
Check == /\ alive /\ card /\ phase = "copying" /\ saved = 2 /\ checked' = TRUE /\ phase' = "sharing"
         /\ UNCHANGED <<outside, alive, mode, born, was, work, saved, whole, restarted, moving>>

\* Moving on: a finished staged torrent goes on sharing from the saved file, and then its first copy is freed.
Ready == alive /\ Open /\ phase = "sharing"
Whole == IF Design = "size" THEN saved \in {2, 3} ELSE saved = 2
\* Reads every piece of the saved file, only to read. A file the person changed doesn't match and nothing else happens.
\* After a stop with the note still there, the file is read once more before its first copy goes.
Read == /\ Ready /\ (mode = "staged" \/ note = "owed") /\ checked /\ ~read /\ Whole /\ read' = TRUE
        /\ UNCHANGED <<outside, alive, mode, born, phase, was, files, note>>
Record == /\ Design # "nonote" /\ Ready /\ mode = "staged" /\ read /\ note = "none" /\ note' = "owed"
          /\ UNCHANGED <<outside, alive, mode, born, phase, was, files, read>>
\* The engine's saved row names the picked folder from here on. It is one file put in place in one step.
MoveOn == /\ Ready /\ mode = "staged" /\ read /\ Whole /\ (note = "owed" \/ Design = "nonote") /\ mode' = "direct"
          /\ UNCHANGED <<outside, alive, born, phase, was, files, moving>>
Free == /\ alive /\ work > 0 /\ card
        /\ \/ Ready /\ mode = "direct" /\ read /\ Whole /\ (note = "owed" \/ Design = "nonote")
           \/ Design = "early" /\ phase = "copying" /\ saved > 0
           \/ Design = "freefirst" /\ mode = "staged" /\ read
        /\ work' = 0 /\ note' = "none"
        /\ UNCHANGED <<outside, alive, mode, born, phase, was, saved, checked, whole, restarted, read>>
\* The person changed or deleted the saved file before the first copy was freed: the torrent goes back to that copy.
Back == /\ Design # "stay" /\ Ready /\ mode = "direct" /\ note = "owed" /\ saved # 2 /\ work = 2
        /\ mode' = "staged" /\ note' = "none" /\ read' = FALSE
        /\ UNCHANGED <<outside, alive, born, phase, was, files>>
Mend == /\ Design = "stay" /\ Ready /\ mode = "direct" /\ note = "owed" /\ saved = 3 /\ saved' = 2
        /\ UNCHANGED <<outside, alive, mode, born, phase, was, work, checked, whole, restarted, moving>>

\* A note of a torrent whose row still names Maglev's own folder says nothing happened yet, so it goes.
Start == /\ ~alive /\ alive' = TRUE /\ UNCHANGED <<outside, born>> /\ read' = FALSE
         /\ note' = IF mode = "staged" THEN "none" ELSE note
         /\ IF mode = "direct" /\ ~Open /\ phase # "held"
            THEN IF Design = "recreate"
                 THEN /\ restarted' = (restarted \/ saved > 0) /\ saved' = 0 /\ checked' = FALSE
                      /\ phase' = "running" /\ UNCHANGED <<mode, was, work, whole>>
                 ELSE /\ phase' = "held" /\ was' = phase /\ UNCHANGED <<mode, files>>
            ELSE IF Design = "follow" /\ mode = "staged" /\ access /\ phase = "running"
                 THEN /\ mode' = "direct" /\ restarted' = (restarted \/ work > 0)
                      /\ UNCHANGED <<phase, was, work, saved, checked, whole>>
                 ELSE UNCHANGED <<mode, phase, was, files>>
Release == /\ Design # "sticky" /\ alive /\ phase = "held" /\ Open /\ phase' = was
           /\ UNCHANGED <<outside, alive, mode, born, was, files, moving>>

Work == Add \/ Write \/ Copy \/ Check \/ Read \/ Record \/ MoveOn \/ Free \/ Back \/ Mend \/ Start \/ Release
Next == Grant \/ Revoke \/ Eject \/ Insert \/ Die \/ Touch \/ Work \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

OneCopy == born = "direct" => work = 0
NoLoss == whole => (work = 2 \/ (saved = 2 /\ checked) \/ given)
\* A finished torrent whose row is settled has its files where the row says.
RowWhole == (phase = "sharing" /\ note = "none") => (IF mode = "staged" THEN work = 2 ELSE saved = 2 \/ given)
\* Only the person touches a file the person changed.
TheirFile == [][(saved = 3 /\ saved' # 3) => changes' # changes]_vars
NoRestart == ~restarted
NoBlindWrite == (alive /\ mode = "direct" /\ phase # "held") => Open
ModeKept == [][(mode # "none" /\ mode' # mode) => 
                 \/ (mode = "staged" /\ mode' = "direct" /\ saved = 2) \/ (mode = "direct" /\ mode' = "staged" /\ work = 2)]_vars
Returns == <>[]Open => <>[](phase # "held")
\* A saved file the person changed or deleted never takes over, so the first copy stays then.
Settles == <>[]Open => <>[](work = 0 \/ saved # 2)
=======================================================================
