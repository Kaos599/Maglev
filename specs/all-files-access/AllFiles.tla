--------------------------- MODULE AllFiles ---------------------------
EXTENDS Integers
CONSTANT Design
\* One download into a picked folder that Android lets Maglev write by path only with access to all files.
\* work is the copy in Maglev's own folder, saved is the one in the picked folder: 0 nothing, 1 a part, 2 whole, 3 changed
\* by the person. mode is the folder in the engine's saved row. read: every piece of the saved file was just read back; it
\* is known only while Maglev runs. note is on disk: this torrent moves on, and its first copy may still be there.
\* given: the person changed or deleted the only whole copy left, which is theirs to do. bad: a piece of the saved file can't
\* be read, for a moment or for good. fails counts the reads that failed, on disk. other: a second torrent found the saved file and uses it as its own.
VARIABLES access, card, alive, mode, born, phase, was, work, saved, checked, whole, restarted, changes, read, note, given,
          bad, fails, other
aside == <<given, bad, fails, other>>
vars == <<access, card, alive, mode, born, phase, was, work, saved, checked, whole, restarted, changes, read, note, aside>>
outside == <<access, card, changes, aside>>
moving == <<read, note>>
files == <<work, saved, checked, whole, restarted>>
Open == access /\ card
Ready == alive /\ Open /\ phase = "sharing"

Init == /\ access \in BOOLEAN /\ card = TRUE /\ alive = TRUE /\ mode = "none" /\ born = "none"
        /\ phase = "none" /\ was = "none" /\ work = 0 /\ saved = 0 /\ checked = FALSE
        /\ whole = FALSE /\ restarted = FALSE /\ changes = 0
        /\ read = FALSE /\ note = "none" /\ given = FALSE /\ bad = FALSE /\ fails = 0 /\ other = "no"

Grant == /\ ~access /\ changes < 4 /\ access' = TRUE /\ changes' = changes + 1
         /\ UNCHANGED <<card, alive, mode, born, phase, was, files, moving, aside>>
\* Android ends an app when it takes the access away, and ends one that holds files on a card being ejected.
Revoke == /\ access /\ changes < 4 /\ access' = FALSE /\ alive' = FALSE /\ changes' = changes + 1
          /\ UNCHANGED <<card, mode, born, phase, was, files, moving, aside>>
Eject == /\ card /\ changes < 4 /\ card' = FALSE /\ alive' = FALSE /\ changes' = changes + 1
         /\ UNCHANGED <<access, mode, born, phase, was, files, moving, aside>>
Insert == /\ ~card /\ card' = TRUE /\ UNCHANGED <<access, changes, alive, mode, born, phase, was, files, moving, aside>>
Die == /\ alive /\ changes < 4 /\ alive' = FALSE /\ changes' = changes + 1
       /\ UNCHANGED <<access, card, mode, born, phase, was, files, moving, aside>>

\* The person edits the saved file or deletes it in a file manager.
Touch == /\ checked /\ saved = 2 /\ changes < 4 /\ saved' \in {0, 3} /\ given' = (given \/ work # 2)
         /\ changes' = changes + 1
         /\ UNCHANGED <<access, card, alive, mode, born, phase, was, work, checked, whole, restarted, moving, bad, fails, other>>
Rot == /\ ~bad /\ saved = 2 /\ changes < 4 /\ bad' = TRUE /\ changes' = changes + 1
       /\ UNCHANGED <<access, card, alive, mode, born, phase, was, files, moving, given, fails, other>>
Heal == /\ bad /\ changes < 4 /\ bad' = FALSE /\ changes' = changes + 1
        /\ UNCHANGED <<access, card, alive, mode, born, phase, was, files, moving, given, fails, other>>
\* A second torrent of the same release finishes, finds the saved file and keeps no copy of its own.
Borrow == /\ alive /\ checked /\ saved = 2 /\ phase # "gone" /\ other = "no" /\ other' = "uses"
          /\ UNCHANGED <<access, card, changes, alive, mode, born, phase, was, files, moving, given, bad, fails>>
\* The person removes the torrent with its files. A saved file the person changed is not Maglev's to delete. What it looked
\* like when it was read whole is kept on disk for that, and is not renewed when the file is looked at again.
Remove == /\ Ready /\ phase' = "gone" /\ work' = 0 /\ whole' = FALSE /\ note' = "none" /\ read' = FALSE
          /\ saved' = IF (saved = 2 /\ (other = "no" \/ Design = "noask")) \/ Design = "bypath" THEN 0 ELSE saved
          /\ UNCHANGED <<outside, alive, mode, born, was, checked, restarted>>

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
Whole == IF Design = "size" THEN saved \in {2, 3} ELSE saved = 2
\* Reads every piece of the saved file, only to read. A file the person changed doesn't match and nothing else happens.
\* After a stop with the note still there, the file is read once more before its first copy goes.
Read == /\ Ready /\ (mode = "staged" \/ note = "owed") /\ checked /\ ~read /\ Whole /\ ~bad /\ fails < 3 /\ read' = TRUE
        /\ UNCHANGED <<outside, alive, mode, born, phase, was, files, note>>
\* A read that fails is tried again later, but not for ever: it can be many gigabytes.
ReadFails == /\ Ready /\ (mode = "staged" \/ note = "owed") /\ checked /\ ~read /\ Whole /\ bad /\ fails < 3
             /\ fails' = IF Design = "again" THEN 1 - fails ELSE fails + 1
             /\ UNCHANGED <<access, card, changes, alive, mode, born, phase, was, files, moving, given, bad, other>>
Record == /\ Design # "nonote" /\ Ready /\ mode = "staged" /\ read /\ other = "no" /\ note = "none" /\ note' = "owed"
          /\ UNCHANGED <<outside, alive, mode, born, phase, was, files, read>>
\* The engine's saved row names the picked folder from here on. It is one file put in place in one step.
MoveOn == /\ Ready /\ mode = "staged" /\ read /\ Whole /\ (note = "owed" \/ Design = "nonote") /\ mode' = "direct"
          /\ UNCHANGED <<outside, alive, born, phase, was, files, moving>>
\* The saved file changed after the note was written, so the torrent doesn't switch.
Drop == /\ Ready /\ mode = "staged" /\ note = "owed" /\ ~Whole /\ note' = "none" /\ read' = FALSE
        /\ UNCHANGED <<outside, alive, mode, born, phase, was, files>>
\* File by file, so Maglev can end in the middle. The note goes only after the last one.
Free == /\ alive /\ work > 0 /\ card
        /\ \/ Ready /\ mode = "direct" /\ read /\ Whole /\ (note = "owed" \/ Design = "nonote")
           \/ Design = "early" /\ phase = "copying" /\ saved > 0
           \/ Design = "freefirst" /\ mode = "staged" /\ read
        /\ work' = work - 1
        /\ UNCHANGED <<outside, alive, mode, born, phase, was, saved, checked, whole, restarted, moving>>
Done == /\ Ready /\ mode = "direct" /\ note = "owed" /\ work = 0 /\ read /\ saved = 2 /\ note' = "none"
        /\ UNCHANGED <<outside, alive, mode, born, phase, was, files, read>>
\* The saved file changed, is gone or could not be read three times before the first copy was freed: the torrent goes back to
\* that copy. When a part of it was freed already, the person is asked about the missing files. A second user of a whole saved
\* file is no reason to go back: every removal asks who else uses a file.
Lost == \/ saved # 2
        \/ ~read /\ (fails = 3 \/ (Design = "hasty" /\ bad) \/ (Design = "halfback" /\ other = "uses"))
Back == /\ Design # "stay" /\ Ready /\ mode = "direct" /\ note = "owed" /\ Lost /\ work > 0
        /\ mode' = "staged" /\ note' = "none" /\ read' = FALSE /\ phase' = IF work = 2 THEN phase ELSE "asking"
        /\ UNCHANGED <<outside, alive, born, was, files>>
\* Nothing of the first copy is left: the torrent stays and only reads the saved file. The person is asked when it is not whole.
Keep == /\ Ready /\ mode = "direct" /\ note = "owed" /\ Lost /\ work = 0
        /\ note' = "none" /\ read' = FALSE /\ phase' = IF saved = 2 /\ ~bad THEN phase ELSE "asking"
        /\ UNCHANGED <<outside, alive, mode, born, was, files>>
\* The torrent runs on the saved file, finds a broken piece and downloads it. In the design it waits until the file was read.
Mend == /\ (Design = "stay" \/ (Design = "run" /\ ~read))
        /\ Ready /\ mode = "direct" /\ note = "owed" /\ saved = 3 /\ saved' = 2
        /\ UNCHANGED <<outside, alive, mode, born, phase, was, work, checked, whole, restarted, moving>>

\* A note of a torrent whose row still names Maglev's own folder says nothing happened yet, so it goes.
Start == /\ ~alive /\ alive' = TRUE /\ UNCHANGED <<outside, born>> /\ read' = FALSE
         /\ note' = IF mode = "staged" THEN "none" ELSE note
         /\ IF mode = "direct" /\ ~Open /\ phase \notin {"held", "gone"}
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

Work == Add \/ Write \/ Copy \/ Check \/ Read \/ ReadFails \/ Record \/ MoveOn \/ Drop \/ Free \/ Done \/ Back \/ Keep \/ Mend
        \/ Start \/ Release
Next == Grant \/ Revoke \/ Eject \/ Insert \/ Die \/ Touch \/ Rot \/ Heal \/ Borrow \/ Remove \/ Work \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

OneCopy == born = "direct" => work = 0
NoLoss == whole => (work = 2 \/ (saved = 2 /\ checked) \/ given)
\* A finished torrent whose row is settled has its files where the row says.
RowWhole == (phase = "sharing" /\ note = "none") => (IF mode = "staged" THEN work = 2 ELSE saved = 2 \/ given)
\* Only the person touches a file the person changed.
TheirFile == [][(saved = 3 /\ saved' # 3) => changes' # changes]_vars
NoRestart == ~restarted
NoBlindWrite == (alive /\ mode = "direct" /\ phase \notin {"held", "gone"}) => Open
\* Only the person takes the file from another torrent that uses it.
OthersFile == [][(other = "uses" /\ saved = 2 /\ saved' # 2) => changes' # changes]_vars
ModeKept == [][(mode # "none" /\ mode' # mode) => 
                 \/ (mode = "staged" /\ mode' = "direct" /\ saved = 2) \/ (mode = "direct" /\ mode' = "staged" /\ work > 0)]_vars
Returns == <>[]Open => <>[](phase # "held")
\* A saved file that changed, can't be read or belongs to another torrent too never takes over, so the first copy stays then.
Settles == <>[]Open => <>[](work = 0 \/ saved # 2 \/ bad \/ fails = 3 \/ other = "uses")
\* A note ends, and a failed read is not repeated for ever.
NoteEnds == <>[]Open => <>[](note = "none")
ReadsEnd == <>[][fails' = fails]_vars
\* After the switch a saved file that is whole is given up only when three reads failed.
Patient == [][(mode = "direct" /\ note = "owed" /\ note' = "none" /\ phase' # "gone" /\ saved = 2 /\ ~read) => fails = 3]_vars
\* The person is asked about missing files only when the saved file is no whole copy.
AsksForCause == [][(phase = "sharing" /\ phase' = "asking") => (saved # 2 \/ fails = 3)]_vars
=======================================================================
