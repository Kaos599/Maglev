---- MODULE SwapSteps ----
EXTENDS Naturals
CONSTANT Design

\* The end of one file's take-over on storage where taking a name is two calls: reserve it with an empty file, then rename
\* over that file. Maglev holds a complete copy when this starts. Every look, every change to a file and every save of the
\* record is a step of its own, and Android can close Maglev between any two of them, twice.
VARIABLES real,    \* what has the real name: orig, none, empty (reserved by Maglev), copy, theirs (another app's new file)
          copy,    \* where the complete copy is: temp, placed, beside, dropped
          jr,      \* the saved step: copied, deleting, gone, done (the record is dropped)
          on,      \* Maglev runs
          rec,     \* it is putting the record straight: at every start, before every run, and when the torrent is removed
          look,    \* what the last look at the real name found, or "-"
          held,    \* the name was reserved in this run and the rename comes next
          moved,   \* nothing is left to do with the copy and saving that comes next
          torrent, \* the torrent is in the list, so a run can come
          stops, others
vars == <<real, copy, jr, on, rec, look, held, moved, torrent, stops, others>>

Init == /\ real = "orig" /\ copy = "temp" /\ jr = "copied" /\ on = TRUE /\ rec = FALSE /\ look = "-"
        /\ held = FALSE /\ moved = FALSE /\ torrent = TRUE /\ stops = 0 /\ others = 0

Idle == on /\ copy = "temp" /\ ~held /\ ~moved
Run == Idle /\ ~rec /\ torrent
Fix == Idle /\ rec /\ look # "-"
Trusting == Design = "name"

\* ---- the run ----
SaveDeleting == /\ Run /\ jr = "copied" /\ real # "none" /\ jr' = "deleting" /\ look' = "-"
                /\ UNCHANGED <<real, copy, on, rec, held, moved, torrent, stops, others>>
\* By its size, date and ends.
Look == /\ Run /\ jr = "deleting" /\ look = "-" /\ look' = real
        /\ UNCHANGED <<real, copy, jr, on, rec, held, moved, torrent, stops, others>>
Delete == /\ Run /\ jr = "deleting" /\ look = "orig" /\ look' = "deleted"
          /\ real' = IF real = "orig" THEN "none" ELSE real
          /\ UNCHANGED <<copy, jr, on, rec, held, moved, torrent, stops, others>>
SaveGone == /\ Run
            /\ \/ jr = "deleting" /\ look = "deleted"
               \/ jr = "copied" /\ real = "none"
            /\ jr' = "gone" /\ look' = "-" /\ UNCHANGED <<real, copy, on, rec, held, moved, torrent, stops, others>>
\* The look found nothing it could open: the step goes back and the next run looks again.
LookedAtNothing == /\ Run /\ jr = "deleting" /\ look = "none" /\ jr' = "copied" /\ look' = "-"
                   /\ UNCHANGED <<real, copy, on, rec, held, moved, torrent, stops, others>>
\* The name holds something that isn't the original any more, and is shorter than what was copied. The rejected design
\* takes an empty one for the original changed since, and drops the copy.
DropChanged == /\ Run /\ jr = "deleting" /\ look \in {"empty", "theirs"}
               /\ copy' = IF Trusting /\ look = "empty" THEN "dropped" ELSE "beside"
               /\ moved' = TRUE /\ UNCHANGED <<real, jr, on, rec, look, held, torrent, stops, others>>

\* ---- the two calls, for the run and for a record put straight ----
Placing == \/ Run /\ jr = "gone"
           \/ Fix /\ look = "none" /\ (jr # "copied" \/ (~torrent /\ Design # "hidden"))
Reserve == /\ Placing /\ real = "none" /\ real' = "empty" /\ held' = TRUE
           /\ UNCHANGED <<copy, jr, on, rec, look, moved, torrent, stops, others>>
Rename == /\ on /\ held /\ real = "empty" /\ real' = "copy" /\ copy' = "placed" /\ held' = FALSE /\ moved' = TRUE
          /\ UNCHANGED <<jr, on, rec, look, torrent, stops, others>>
Beside == /\ Placing /\ real # "none" /\ copy' = "beside" /\ moved' = TRUE
          /\ UNCHANGED <<real, jr, on, rec, look, held, torrent, stops, others>>
Save == /\ on /\ moved /\ jr' = "done" /\ moved' = FALSE /\ rec' = FALSE /\ look' = "-"
        /\ UNCHANGED <<real, copy, on, held, torrent, stops, others>>

\* ---- putting the record straight ----
Start == /\ ~on /\ on' = TRUE /\ rec' = TRUE /\ look' = "-" /\ UNCHANGED <<real, copy, jr, held, moved, torrent, stops, others>>
FixLook == /\ on /\ rec /\ look = "-" /\ look' = real
           /\ UNCHANGED <<real, copy, jr, on, rec, held, moved, torrent, stops, others>>
\* No temporary copy is left, so it was placed, put beside or dropped and only the save is missing. The rejected design
\* tries to put it beside the file at the name, fails, and keeps the record.
FixNoCopy == /\ on /\ rec /\ look # "-" /\ copy # "temp" /\ ~moved
             /\ IF Design = "stuck" THEN rec' = FALSE /\ look' = "-" /\ UNCHANGED moved
                ELSE moved' = TRUE /\ UNCHANGED <<rec, look>>
             /\ UNCHANGED <<real, copy, jr, on, held, torrent, stops, others>>
\* An empty file at the name is Maglev's own reservation.
FixReserved == /\ Fix /\ look = "empty" /\ ~Trusting /\ real = "empty" /\ real' = "copy" /\ copy' = "placed" /\ moved' = TRUE
               /\ UNCHANGED <<jr, on, rec, look, held, torrent, stops, others>>
\* The original is still there, so its delete may not have happened. The rejected design takes any file for the original.
FixBack == /\ Fix /\ jr = "deleting" /\ (look = "orig" \/ (Trusting /\ look # "none")) /\ jr' = "copied" /\ look' = "-"
           /\ UNCHANGED <<real, copy, on, rec, held, moved, torrent, stops, others>>
FixBeside == /\ Fix
             /\ \/ look = "theirs" /\ (jr = "gone" \/ (jr = "deleting" /\ ~Trusting) \/ (jr = "copied" /\ ~torrent))
                \/ look = "empty" /\ Trusting /\ jr = "gone"
             /\ copy' = "beside" /\ moved' = TRUE /\ UNCHANGED <<real, jr, on, rec, look, held, torrent, stops, others>>
\* Copied, and the torrent stays: the next run goes on from here.
FixLeave == /\ Fix /\ jr = "copied" /\ torrent /\ (look # "empty" \/ Trusting) /\ rec' = FALSE /\ look' = "-"
            /\ UNCHANGED <<real, copy, jr, on, held, moved, torrent, stops, others>>
\* Copied, and the torrent is gone: a copy of an original that is still there isn't needed.
FixDrop == /\ Fix /\ jr = "copied" /\ ~torrent /\ (look = "orig" \/ (Trusting /\ look = "empty"))
           /\ copy' = "dropped" /\ moved' = TRUE /\ UNCHANGED <<real, jr, on, rec, look, held, torrent, stops, others>>

\* ---- you, Android and the other app ----
Remove == /\ Run /\ jr # "done" /\ torrent' = FALSE /\ rec' = TRUE /\ look' = "-"
          /\ UNCHANGED <<real, copy, jr, on, held, moved, stops, others>>
Stop == /\ on /\ jr # "done" /\ stops < 2 /\ stops' = stops + 1 /\ on' = FALSE /\ rec' = FALSE /\ look' = "-"
        /\ held' = FALSE /\ moved' = FALSE /\ UNCHANGED <<real, copy, jr, torrent, others>>
\* The other app deletes its own file. Between a look and what follows it this is the gap README names.
Vanish == /\ others = 0 /\ real = "orig" /\ copy = "temp" /\ look = "-" /\ real' = "none" /\ others' = 1
          /\ UNCHANGED <<copy, jr, on, rec, look, held, moved, torrent, stops>>
\* Another app makes a new file while the name is free, also between a look and the reserve. It leaves a taken name alone.
Other == /\ others < 2 /\ real = "none" /\ real' = "theirs" /\ others' = 2
         /\ UNCHANGED <<copy, jr, on, rec, look, held, moved, torrent, stops>>

Maglev == \/ SaveDeleting \/ Look \/ Delete \/ SaveGone \/ LookedAtNothing \/ DropChanged
          \/ Reserve \/ Rename \/ Beside \/ Save
          \/ Start \/ FixLook \/ FixNoCopy \/ FixReserved \/ FixBack \/ FixBeside \/ FixLeave \/ FixDrop
Next == Maglev \/ Remove \/ Stop \/ Vanish \/ Other
Spec == Init /\ [][Next]_vars /\ WF_vars(Maglev)

\* The bytes are at the real name or in a copy, at every moment.
BytesKept == copy # "dropped" \/ real = "orig"
TheirsKept == [][real = "theirs" => real' = "theirs"]_real
\* The record goes in the end, and only once the copy is at a name you can see or isn't needed.
Settles == <>(jr = "done" /\ copy # "temp")
====
