---- MODULE PartIdentity ----
CONSTANT Design

\* A paused download goes on with its part file. The device and inode numbers saved for that file change when the phone
\* restarts or a memory card is mounted again, with the file untouched. Another app can also put its own file at the name.
VARIABLES file,       \* ours, theirs: the saved record (position, length, server's mark) describes only ours
          known,      \* the file has the saved numbers
          mayDelete,  \* Maglev may delete the file when the download starts over
          moved,      \* the numbers have changed at least once
          state,      \* paused, running, refused
          deleted     \* none, ours, theirs
vars == <<file, known, mayDelete, moved, state, deleted>>

Init == /\ file = "ours" /\ known = TRUE /\ mayDelete = TRUE /\ moved = FALSE /\ state = "paused" /\ deleted = "none"

Remount == known /\ known' = FALSE /\ moved' = TRUE /\ UNCHANGED <<file, mayDelete, state, deleted>>
Substitute == file = "ours" /\ file' = "theirs" /\ known' = FALSE /\ moved' = TRUE /\ UNCHANGED <<mayDelete, state, deleted>>

Resume == /\ state = "paused"
          /\ IF known THEN state' = "running" /\ UNCHANGED <<known, mayDelete>>
             ELSE IF Design = "numbers" \/ (Design # "name" /\ file = "theirs")
               THEN state' = "refused" /\ UNCHANGED <<known, mayDelete>>
             ELSE /\ state' = "running" /\ known' = TRUE /\ mayDelete' = (mayDelete /\ Design = "keepsRight")
          /\ UNCHANGED <<file, moved, deleted>>
Pause == state = "running" /\ state' = "paused" /\ UNCHANGED <<file, known, mayDelete, moved, deleted>>
StartOver == /\ deleted = "none" /\ known /\ mayDelete /\ deleted' = file /\ UNCHANGED <<file, known, mayDelete, moved, state>>

Next == Remount \/ Substitute \/ Resume \/ Pause \/ StartOver
Spec == Init /\ [][Next]_vars

\* An untouched file always goes on.
Continues == file = "ours" => state # "refused"
\* Nothing is written into another app's file.
OnlyOurs == [][(state = "paused" /\ state' = "running") => file = "ours"]_vars
\* What was recognised only by its record is never deleted: the record can't tell a copy from the original.
RightEnds == [][(~known /\ known') => ~mayDelete']_vars
====
