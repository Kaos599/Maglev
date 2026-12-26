---- MODULE SwapSteps ----
EXTENDS Naturals
CONSTANT Design

\* The end of one file's take-over on storage where taking a name is two calls: reserve it with an empty file, then rename
\* over that file. Maglev holds a complete copy when this starts. Every look, every change to a file and every save of the
\* record is a step of its own, and Android can close Maglev between any two of them, twice. The storage can turn read-only
\* or go away between any two of them too, twice, and a rename can fail by itself once. It always comes back in the end.
VARIABLES real,    \* what has the real name: orig, none, empty (reserved by Maglev), copy, theirs (another app's new file)
          copy,    \* where the complete copy is: temp, placed, beside, dropped
          jr,      \* the saved step: copied, deleting, gone, done (the record is dropped)
          on,      \* Maglev runs
          rec,     \* it is putting the record straight: at every start, before every run, and when the torrent is removed
          look,    \* what the last look at the real name found, or "-"
          held,    \* the name was reserved in this run and the rename comes next
          moved,   \* nothing is left to do with the copy and saving that comes next
          torrent, \* the torrent is in the list, so a run can come
          stops, others,
          card,    \* ok, readonly (every change fails, every look works) or out (every look finds nothing)
          wait,    \* this run or start gave up; the next one, whenever it comes, puts the record straight first
          trouble, failed
vars == <<real, copy, jr, on, rec, look, held, moved, torrent, stops, others, card, wait, trouble, failed>>
storage == <<card, wait, trouble, failed>>

Init == /\ real = "orig" /\ copy = "temp" /\ jr = "copied" /\ on = TRUE /\ rec = FALSE /\ look = "-"
        /\ held = FALSE /\ moved = FALSE /\ torrent = TRUE /\ stops = 0 /\ others = 0
        /\ card = "ok" /\ wait = FALSE /\ trouble = 0 /\ failed = FALSE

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
               \/ jr = "copied" /\ (real = "none" \/ card = "out")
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
FixNoCopy == /\ on /\ rec /\ look # "-" /\ (copy # "temp" \/ (Design = "unseen" /\ card = "out")) /\ ~moved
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
                \/ look = "orig" /\ jr = "gone"
             /\ copy' = "beside" /\ moved' = TRUE /\ UNCHANGED <<real, jr, on, rec, look, held, torrent, stops, others>>
\* Copied, and the torrent stays: the next run goes on from here.
FixLeave == /\ Fix /\ jr = "copied" /\ torrent /\ (look # "empty" \/ Trusting) /\ rec' = FALSE /\ look' = "-"
            /\ UNCHANGED <<real, copy, jr, on, held, moved, torrent, stops, others>>
\* Copied, and the torrent is gone: a copy of an original that is still there isn't needed.
FixDrop == /\ Fix /\ jr = "copied" /\ ~torrent /\ (look = "orig" \/ (Trusting /\ look = "empty"))
           /\ copy' = "dropped" /\ moved' = TRUE /\ UNCHANGED <<real, jr, on, rec, look, held, torrent, stops, others>>

\* ---- storage that says no ----
\* The rename over the reserved name fails: the reservation goes again, and the entry stays for the next start.
RenameFails == /\ on /\ held /\ card = "ok" /\ ~failed /\ failed' = TRUE /\ real' = "none" /\ held' = FALSE /\ wait' = TRUE
               /\ UNCHANGED <<copy, jr, on, rec, look, moved, torrent, stops, others, card, trouble>>
\* The provider didn't delete. On a card that is out the name can't be seen either, which reads as deleted.
DeleteUnseen == /\ Run /\ jr = "deleting" /\ look = "orig" /\ card = "out" /\ look' = "deleted"
                /\ UNCHANGED <<real, copy, jr, on, rec, held, moved, torrent, stops, others>>
\* The original is still there whole: the copy goes, or stays listed as copied while the card refuses that too.
DeleteRefused == /\ Run /\ jr = "deleting" /\ look = "orig" /\ real = "orig" /\ card # "out"
                 /\ IF card = "ok" THEN copy' = "dropped" /\ moved' = TRUE /\ UNCHANGED <<jr, look, wait>>
                    ELSE IF Design = "forgets" THEN jr' = "done" /\ look' = "-" /\ UNCHANGED <<copy, moved, wait>>
                    ELSE jr' = "copied" /\ look' = "-" /\ wait' = TRUE /\ UNCHANGED <<copy, moved>>
                 /\ UNCHANGED <<real, on, rec, held, torrent, stops, others, card, trouble, failed>>
\* Every other change. A removed torrent's copy that couldn't be settled is `gone` from then on, so the next start puts
\* it at a name of its own.
Changes == Reserve \/ Rename \/ Beside \/ DropChanged \/ FixReserved \/ FixBeside \/ FixDrop
Refused == /\ card # "ok" /\ ENABLED Changes /\ wait' = TRUE /\ held' = FALSE /\ rec' = FALSE /\ look' = "-"
           /\ jr' = IF rec /\ ~torrent /\ jr = "copied" /\ card = "readonly" THEN "gone" ELSE jr
           /\ UNCHANGED <<real, copy, on, moved, torrent, stops, others, card, trouble, failed>>
\* The folder can't be seen, looked at after the copy wasn't found: the entry waits as it is. The rejected design looked
\* at the folder before that, and takes a card that went in between for a copy that is gone.
Unseen == /\ on /\ card = "out" /\ ~held /\ ~moved /\ jr # "done"
          /\ \/ rec /\ (look = "-" \/ Design # "unseen") /\ UNCHANGED jr
             \/ ~rec /\ jr = "deleting" /\ look = "-" /\ jr' = "copied"
          /\ wait' = TRUE /\ rec' = FALSE /\ look' = "-"
          /\ UNCHANGED <<real, copy, on, held, moved, torrent, stops, others, card, trouble, failed>>
\* The next Continue or the next start.
Again == /\ on /\ wait /\ wait' = FALSE /\ rec' = TRUE /\ look' = "-"
         /\ UNCHANGED <<real, copy, jr, on, held, moved, torrent, stops, others, card, trouble, failed>>
CardGoes == /\ card = "ok" /\ trouble < 2 /\ trouble' = trouble + 1 /\ card' \in {"readonly", "out"}
            /\ UNCHANGED <<real, copy, jr, on, rec, look, held, moved, torrent, stops, others, wait, failed>>
CardBack == /\ card # "ok" /\ card' = "ok"
            /\ UNCHANGED <<real, copy, jr, on, rec, look, held, moved, torrent, stops, others, wait, trouble, failed>>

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

Looks == SaveDeleting \/ Look \/ FixLook \/ FixBack \/ FixLeave
Working == ~wait /\ UNCHANGED storage
Maglev == \/ Working /\ (SaveGone \/ LookedAtNothing \/ Save \/ DeleteUnseen)
          \/ Working /\ card # "out" /\ Looks
          \/ Working /\ (card # "out" \/ Design = "unseen") /\ FixNoCopy
          \/ Working /\ card = "ok" /\ (Delete \/ Changes)
          \/ ~wait /\ (DeleteRefused \/ Refused \/ Unseen)
          \/ Start /\ UNCHANGED storage
          \/ Again
Next == \/ Maglev \/ RenameFails \/ CardGoes \/ CardBack
        \/ (Remove \/ Vanish \/ Other) /\ UNCHANGED storage
        \/ Stop /\ wait' = FALSE /\ UNCHANGED <<card, trouble, failed>>
Spec == Init /\ [][Next]_vars /\ WF_vars(Maglev) /\ WF_vars(CardBack)

\* The bytes are at the real name or in a copy, at every moment.
BytesKept == copy # "dropped" \/ real = "orig"
TheirsKept == [][real = "theirs" => real' = "theirs"]_real
\* The record goes in the end, and only once the copy is at a name you can see or isn't needed.
Settles == <>(jr = "done" /\ copy # "temp")
====
