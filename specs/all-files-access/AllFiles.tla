--------------------------- MODULE AllFiles ---------------------------
EXTENDS Integers
CONSTANT Design
\* One download into a picked folder that Android lets Maglev write by path only with access to all files.
\* work is the copy in Maglev's own folder, saved is the one in the picked folder: 0 nothing, 1 a part, 2 whole.
VARIABLES access, card, alive, mode, born, phase, was, work, saved, checked, whole, restarted, changes
vars == <<access, card, alive, mode, born, phase, was, work, saved, checked, whole, restarted, changes>>
outside == <<access, card, changes>>
files == <<work, saved, checked, whole, restarted>>
Open == access /\ card

Init == /\ access \in BOOLEAN /\ card = TRUE /\ alive = TRUE /\ mode = "none" /\ born = "none"
        /\ phase = "none" /\ was = "none" /\ work = 0 /\ saved = 0 /\ checked = FALSE
        /\ whole = FALSE /\ restarted = FALSE /\ changes = 0

Grant == /\ ~access /\ changes < 3 /\ access' = TRUE /\ changes' = changes + 1
         /\ UNCHANGED <<card, alive, mode, born, phase, was, files>>
\* Android ends an app when it takes the access away, and ends one that holds files on a card being ejected.
Revoke == /\ access /\ changes < 3 /\ access' = FALSE /\ alive' = FALSE /\ changes' = changes + 1
          /\ UNCHANGED <<card, mode, born, phase, was, files>>
Eject == /\ card /\ changes < 3 /\ card' = FALSE /\ alive' = FALSE /\ changes' = changes + 1
         /\ UNCHANGED <<access, mode, born, phase, was, files>>
Insert == /\ ~card /\ card' = TRUE /\ UNCHANGED <<access, changes, alive, mode, born, phase, was, files>>
Die == /\ alive /\ changes < 3 /\ alive' = FALSE /\ changes' = changes + 1
       /\ UNCHANGED <<access, card, mode, born, phase, was, files>>

Add == /\ alive /\ card /\ mode = "none" /\ phase' = "running"
       /\ mode' = IF access THEN "direct" ELSE "staged" /\ born' = mode'
       /\ UNCHANGED <<outside, alive, was, files>>
Write == /\ alive /\ phase = "running"
         /\ \/ /\ mode = "direct" /\ Open /\ saved' = saved + 1 /\ UNCHANGED work
               /\ checked' = (saved' = 2) /\ whole' = (saved' = 2)
               /\ phase' = IF saved' = 2 THEN "sharing" ELSE phase
            \/ /\ mode = "staged" /\ work' = work + 1 /\ UNCHANGED <<saved, checked>>
               /\ whole' = (work' = 2) /\ phase' = IF work' = 2 THEN "copying" ELSE phase
         /\ UNCHANGED <<outside, alive, mode, born, was, restarted>>
\* The copy goes through the folder the person picked, so it needs no access to all files.
Copy == /\ alive /\ card /\ phase = "copying" /\ saved < 2 /\ saved' = saved + 1
        /\ UNCHANGED <<outside, alive, mode, born, phase, was, work, checked, whole, restarted>>
Check == /\ alive /\ card /\ phase = "copying" /\ saved = 2 /\ checked' = TRUE /\ phase' = "sharing"
         /\ UNCHANGED <<outside, alive, mode, born, was, work, saved, whole, restarted>>
\* A finished torrent shares from the saved file only once every piece of it has been read back.
MoveOn == /\ alive /\ Open /\ mode = "staged" /\ phase = "sharing" /\ checked /\ mode' = "direct"
          /\ UNCHANGED <<outside, alive, born, phase, was, files>>
Free == /\ alive /\ work > 0 /\ card
        /\ \/ mode = "direct" /\ checked
           \/ Design = "early" /\ phase = "copying" /\ saved > 0
        /\ work' = 0 /\ UNCHANGED <<outside, alive, mode, born, phase, was, saved, checked, whole, restarted>>

Start == /\ ~alive /\ alive' = TRUE /\ UNCHANGED <<outside, born>>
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
           /\ UNCHANGED <<outside, alive, mode, born, was, files>>

Work == Add \/ Write \/ Copy \/ Check \/ MoveOn \/ Free \/ Start \/ Release
Next == Grant \/ Revoke \/ Eject \/ Insert \/ Die \/ Work \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

OneCopy == born = "direct" => work = 0
NoLoss == whole => (work = 2 \/ (saved = 2 /\ checked))
NoRestart == ~restarted
NoBlindWrite == (alive /\ mode = "direct" /\ phase # "held") => Open
ModeKept == [][(mode # "none" /\ mode' # mode) => (mode = "staged" /\ mode' = "direct" /\ checked)]_vars
Returns == <>[]Open => <>[](phase # "held")
Settles == <>[]Open => <>[](work = 0)
=======================================================================
