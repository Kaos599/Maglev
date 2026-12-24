---- MODULE UntrackedResume ----
EXTENDS Naturals
CONSTANT Design

\* A staged torrent with no import record: an older version added it, or its record couldn't be saved. Resume has to start
\* it with one tap, but only after its files on the phone were checked. A Pause and a process death can come at any point.
VARIABLES record,   \* none, check, done
          start,    \* the saved start the check owes
          files,    \* staged, or freed after the torrent stopped sharing
          checked, running, wiped, paused, taps, deaths
vars == <<record, start, files, checked, running, wiped, paused, taps, deaths>>

Init == /\ record = "none" /\ start = FALSE /\ files \in {"staged", "freed"} /\ checked = FALSE
        /\ running = FALSE /\ wiped = FALSE /\ paused = TRUE /\ taps = 0 /\ deaths = 0

\* One write saves the check and the start it owes.
Resume == /\ ~running /\ taps < 2 /\ taps' = taps + 1 /\ paused' = FALSE
          /\ IF files = "freed" /\ Design # "checkFreed" THEN UNCHANGED <<record, start, running>>
             ELSE IF record = "done" \/ Design = "trust" THEN running' = TRUE /\ UNCHANGED <<record, start>>
             ELSE IF Design = "refuse" THEN UNCHANGED <<record, start, running>>
             ELSE record' = "check" /\ start' = TRUE /\ UNCHANGED running
          /\ UNCHANGED <<files, checked, wiped, deaths>>

Check == /\ record = "check" /\ record' = "done" /\ checked' = TRUE
         /\ running' = start /\ start' = FALSE
         /\ wiped' = (files = "freed")
         /\ UNCHANGED <<files, paused, taps, deaths>>

Pause == /\ ~paused /\ paused' = TRUE /\ running' = FALSE /\ start' = FALSE
         /\ UNCHANGED <<record, files, checked, wiped, taps, deaths>>

Die == /\ deaths < 1 /\ deaths' = deaths + 1 /\ UNCHANGED <<record, start, files, checked, running, wiped, paused, taps>>

Next == Resume \/ Check \/ Pause \/ Die
Spec == Init /\ [][Next]_vars /\ WF_vars(Check)

StartsChecked == running => checked
PauseWins == paused => ~running
\* A check of files that were moved to the user's folder would find nothing and download everything again.
FreedStays == ~wiped
OneTap == (~paused /\ files = "staged") ~> (running \/ paused)
====
