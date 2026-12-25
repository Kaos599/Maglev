---- MODULE UntrackedResume ----
EXTENDS Naturals
CONSTANT Design

\* A staged torrent with no import record: an older version added it, or its record couldn't be saved. Resume has to start
\* it with one tap, but only after its files on the phone were checked. A Pause and a process death can come at any point.
VARIABLES record,   \* none, check, done
          start,    \* the saved start the check owes
          files,    \* staged, or freed after the torrent stopped sharing
          reason,   \* why it is paused: limit (it stopped sharing) or user
          checked, running, wiped, paused, taps, deaths
vars == <<record, start, files, reason, checked, running, wiped, paused, taps, deaths>>

Init == /\ record = "none" /\ start = FALSE /\ files \in {"staged", "freed"} /\ checked = FALSE
        /\ reason = (IF files = "freed" THEN "limit" ELSE "user")
        /\ running = FALSE /\ wiped = FALSE /\ paused = TRUE /\ taps = 0 /\ deaths = 0

\* What Resume can tell: the files themselves, or only the reason the torrent stopped.
SeenFreed == files = "freed" /\ (Design = "reasonOnly" => reason = "limit")

\* One write saves the check and the start it owes.
Resume == /\ ~running /\ taps < 2 /\ taps' = taps + 1 /\ paused' = FALSE
          /\ IF SeenFreed /\ Design # "checkFreed" THEN UNCHANGED <<record, start, running>>
             ELSE IF record = "done" \/ Design = "trust" THEN running' = TRUE /\ UNCHANGED <<record, start>>
             ELSE IF Design = "refuse" THEN UNCHANGED <<record, start, running>>
             ELSE record' = "check" /\ start' = TRUE /\ UNCHANGED running
          /\ UNCHANGED <<files, reason, checked, wiped, deaths>>

Check == /\ record = "check" /\ record' = "done" /\ checked' = TRUE
         /\ running' = start /\ start' = FALSE
         /\ wiped' = (files = "freed")
         /\ UNCHANGED <<files, reason, paused, taps, deaths>>

Pause == /\ ~paused /\ paused' = TRUE /\ running' = FALSE /\ start' = FALSE
         /\ UNCHANGED <<record, files, reason, checked, wiped, taps, deaths>>

\* Pause all also reaches a torrent that stopped by itself, and its reason is then the user's.
PauseAll == /\ reason = "limit" /\ reason' = "user" /\ paused' = TRUE /\ running' = FALSE /\ start' = FALSE
            /\ UNCHANGED <<record, files, checked, wiped, taps, deaths>>

Die == /\ deaths < 1 /\ deaths' = deaths + 1 /\ UNCHANGED <<record, start, files, reason, checked, running, wiped, paused, taps>>

Next == Resume \/ Check \/ Pause \/ PauseAll \/ Die
Spec == Init /\ [][Next]_vars /\ WF_vars(Check)

StartsChecked == running => checked
PauseWins == paused => ~running
\* A check of files that were moved to the user's folder would find nothing and download everything again.
FreedStays == ~wiped
OneTap == (~paused /\ files = "staged") ~> (running \/ paused)
====
