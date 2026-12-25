---- MODULE PublishName ----
EXTENDS Naturals
CONSTANT Design

\* A finished part file takes its final name on storage that has neither hard links nor a rename that refuses to replace.
\* Another app can make a file with the same name at any point, and Android can close Maglev between any two calls.
VARIABLES bytes,    \* where the download is: part (under the part name), name (at the wanted name), numbered (at the next free one)
          name,     \* what has the wanted name: none, empty (reserved by Maglev), ours, theirs, theirsEmpty, theirsFresh
          aside,    \* what Settle moved into a hidden folder to look at again: none, empty, theirs, theirsEmpty, theirsFresh
          step,     \* idle, settling, aside, refused, noted, reserved, checked, moved, looked, taken, done
          noted,    \* a hidden note says which name Maglev is about to reserve
          kept,     \* the note of a name that could not be settled yet, which the next name leaves alone
          full,     \* storage makes no new folder
          replaced, \* another app's file was lost
          deaths
vars == <<bytes, name, aside, step, noted, kept, full, replaced, deaths>>

Notes == Design \in {"reserve", "noCheck", "writer", "noTime", "byName", "sameMoment", "dropsNote"}
\* Another app's file, and one of those that has no bytes yet.
Theirs == {"theirs", "theirsEmpty", "theirsFresh"}
Blank == {"empty", "theirsEmpty", "theirsFresh"}

Init == /\ bytes = "part" /\ name = "none" /\ aside = "none" /\ step = "idle" /\ noted = FALSE /\ kept = FALSE
        /\ full \in BOOLEAN /\ replaced = FALSE /\ deaths = 0

\* A note from a try that was cut off is settled first. The empty file it names goes only when it was made in the moment
\* after the note, which is what "empty" stands for here. "noTime" takes any empty file at that name for Maglev's own.
\* "theirsFresh" is another app's empty file made in that same moment, which no call can tell from Maglev's.
Settle == /\ step = "idle" /\ (noted \/ kept)
          /\ LET own == name \in {"empty", "theirsFresh"} \/ (Design = "noTime" /\ name = "theirsEmpty")
             IN step' = (IF own THEN "settling" ELSE "idle") /\ noted' = (own /\ noted) /\ kept' = (own /\ kept)
          /\ UNCHANGED <<bytes, name, aside, full, replaced, deaths>>
\* It is moved into a hidden folder first, where no other app reaches it by its name. "byName" deletes what is at the name.
Aside == /\ step = "settling" /\ (Design = "byName" \/ ~full) /\ name' = "none"
         /\ IF Design = "byName"
            THEN /\ step' = "idle" /\ noted' = FALSE /\ kept' = FALSE
                 /\ replaced' = (replaced \/ name \in Theirs) /\ UNCHANGED aside
            ELSE step' = "aside" /\ aside' = name /\ UNCHANGED <<noted, kept, replaced>>
         /\ UNCHANGED <<bytes, full, deaths>>
\* No folder can be made, so the empty file stays and the finish goes on under another name. The note stays for a later try.
\* "dropsNote" writes the next name into the same note.
Refused == /\ step = "settling" /\ Design # "byName" /\ full
           /\ step' = "refused" /\ noted' = FALSE /\ kept' = (Design # "dropsNote")
           /\ UNCHANGED <<bytes, name, aside, full, replaced, deaths>>
\* Still empty: it goes. With bytes it is another app's by now and goes back, or stays in the folder when the name is taken.
Again == /\ step = "aside" /\ step' = "idle" /\ noted' = FALSE /\ kept' = FALSE
         /\ IF aside \in Blank
            THEN aside' = "none" /\ replaced' = (replaced \/ aside \in Theirs) /\ UNCHANGED name
            ELSE /\ UNCHANGED replaced
                 /\ IF name = "none" THEN name' = aside /\ aside' = "none" ELSE UNCHANGED <<name, aside>>
         /\ UNCHANGED <<bytes, full, deaths>>
Settled == step = "refused" \/ (step = "idle" /\ ~noted /\ ~kept)
\* Closed after the move, or finished in an earlier run: the file is found under its final name.
Found == Settled /\ bytes # "part" /\ step' = "done" /\ UNCHANGED <<bytes, name, aside, noted, kept, full, replaced, deaths>>
\* The name is free, so it is written down before it is reserved. "forgets" writes nothing down.
Note == /\ Settled /\ bytes = "part" /\ (Notes \/ Design = "forgets")
        /\ IF name = "none" THEN step' = "noted" /\ noted' = Notes ELSE step' = "taken" /\ UNCHANGED noted
        /\ UNCHANGED <<bytes, name, aside, kept, full, replaced, deaths>>
\* Creating a file exclusively is one call: it fails when anybody has the name.
Reserve == /\ step = "noted"
           /\ IF name = "none" THEN name' = "empty" /\ step' = "reserved" ELSE step' = "taken" /\ UNCHANGED name
           /\ UNCHANGED <<bytes, aside, noted, kept, full, replaced, deaths>>
Look == /\ Design = "look" /\ step = "idle" /\ bytes = "part"
        /\ step' = (IF name = "none" THEN "looked" ELSE "taken")
        /\ UNCHANGED <<bytes, name, aside, noted, kept, full, replaced, deaths>>
\* The last look, right before the rename: the name still holds the empty file, or it is somebody else's now.
Check == /\ step = "reserved" /\ step' = (IF name = "empty" THEN "checked" ELSE "taken")
         /\ UNCHANGED <<bytes, name, aside, noted, kept, full, replaced, deaths>>
Move == /\ step \in {"looked", "checked"} \/ (Design = "noCheck" /\ step = "reserved")
        /\ replaced' = (replaced \/ name \in Theirs)
        /\ name' = "ours" /\ bytes' = "name" /\ step' = "moved" /\ UNCHANGED <<aside, noted, kept, full, deaths>>
Clear == step = "moved" /\ step' = "done" /\ noted' = FALSE /\ UNCHANGED <<bytes, name, aside, kept, full, replaced, deaths>>
\* The next free number in brackets. It is reserved the same way, with a note of its own.
Numbered == /\ step = "taken" /\ bytes' = "numbered" /\ step' = "done" /\ noted' = FALSE
            /\ UNCHANGED <<name, aside, kept, full, replaced, deaths>>
\* The next start, or Remove, reads a note that was kept.
Later == step = "done" /\ kept /\ step' = "idle" /\ UNCHANGED <<bytes, name, aside, noted, kept, full, replaced, deaths>>

\* Another app takes a free name, with bytes or with nothing in it yet, or puts its own bytes in the empty file before
\* Maglev's last look at it. Between that look and the rename no call can stop it, so the "writer" configuration, which
\* lets it in there too, shows what is left. "sameMoment" lets it make its empty file in the moment after the note.
Other == /\ \/ name = "none" /\ name' \in {"theirs", "theirsEmpty"} \cup (IF Design = "sameMoment" /\ noted THEN {"theirsFresh"} ELSE {})
            \/ name = "empty" /\ (step # "checked" \/ Design = "writer") /\ name' = "theirs"
         /\ UNCHANGED <<bytes, aside, step, noted, kept, full, replaced, deaths>>
\* You make room.
Frees == full /\ full' = FALSE /\ UNCHANGED <<bytes, name, aside, step, noted, kept, replaced, deaths>>
Die == /\ deaths < 2 /\ step # "done" /\ deaths' = deaths + 1 /\ step' = "idle"
       /\ UNCHANGED <<bytes, name, aside, noted, kept, full, replaced>>

Ours == \/ Settle \/ Aside \/ Refused \/ Again \/ Found \/ Note \/ Reserve \/ Look \/ Check \/ Move \/ Clear \/ Numbered
        \/ Later
Next == Ours \/ Other \/ Frees \/ Die
Spec == Init /\ [][Next]_vars /\ WF_vars(Ours) /\ WF_vars(Frees)

NeverReplaces == ~replaced
BytesKept == bytes = "name" => name = "ours"
NothingLeft == step = "done" => (~noted /\ (name = "empty" => kept))
Finishes == <>(step = "done")
Cleaned == <>[](name # "empty" /\ ~noted /\ ~kept)
====
