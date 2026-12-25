---- MODULE PublishName ----
EXTENDS Naturals
CONSTANT Design

\* A finished part file takes its final name on storage that has neither hard links nor a rename that refuses to replace.
\* Another app can make a file with the same name at any point, and Android can close Maglev between any two calls.
VARIABLES part,     \* TRUE while the download's bytes are still under the part name
          name,     \* what has the wanted name: none, empty (reserved by Maglev), ours, theirs, theirsEmpty, theirsFresh
          aside,    \* what Settle moved into a hidden folder to look at again: none, empty, theirs, theirsEmpty, theirsFresh
          step,     \* idle, settling, aside, noted, reserved, checked, moved, looked, taken, done
          noted,    \* a hidden note says which name Maglev is about to reserve
          replaced, \* another app's file was lost
          deaths
vars == <<part, name, aside, step, noted, replaced, deaths>>

Notes == Design \in {"reserve", "noCheck", "writer", "noTime", "byName", "sameMoment"}
\* Another app's file, and one of those that has no bytes yet.
Theirs == {"theirs", "theirsEmpty", "theirsFresh"}
Blank == {"empty", "theirsEmpty", "theirsFresh"}

Init == part = TRUE /\ name = "none" /\ aside = "none" /\ step = "idle" /\ noted = FALSE /\ replaced = FALSE /\ deaths = 0

\* A note from a try that was cut off is settled first. The empty file it names goes only when it was made in the moment
\* after the note, which is what "empty" stands for here. "noTime" takes any empty file at that name for Maglev's own.
\* "theirsFresh" is another app's empty file made in that same moment, which no call can tell from Maglev's.
Settle == /\ step = "idle" /\ noted
          /\ LET own == name \in {"empty", "theirsFresh"} \/ (Design = "noTime" /\ name = "theirsEmpty")
             IN step' = (IF own THEN "settling" ELSE "idle") /\ noted' = own
          /\ UNCHANGED <<part, name, aside, replaced, deaths>>
\* It is moved into a hidden folder first, where no other app reaches it by its name. "byName" deletes what is at the name.
Aside == /\ step = "settling" /\ name' = "none"
         /\ IF Design = "byName"
            THEN step' = "idle" /\ noted' = FALSE /\ replaced' = (replaced \/ name \in Theirs) /\ UNCHANGED aside
            ELSE step' = "aside" /\ aside' = name /\ UNCHANGED <<noted, replaced>>
         /\ UNCHANGED <<part, deaths>>
\* Still empty: it goes. With bytes it is another app's by now and goes back, or stays in the folder when the name is taken.
Again == /\ step = "aside" /\ step' = "idle" /\ noted' = FALSE
         /\ IF aside \in Blank
            THEN aside' = "none" /\ replaced' = (replaced \/ aside \in Theirs) /\ UNCHANGED name
            ELSE /\ UNCHANGED replaced
                 /\ IF name = "none" THEN name' = aside /\ aside' = "none" ELSE UNCHANGED <<name, aside>>
         /\ UNCHANGED <<part, deaths>>
\* Closed after the move: the file is found under its final name.
Found == step = "idle" /\ ~noted /\ ~part /\ step' = "done" /\ UNCHANGED <<part, name, aside, noted, replaced, deaths>>
\* The name is free, so it is written down before it is reserved. "forgets" writes nothing down.
Note == /\ step = "idle" /\ ~noted /\ part /\ (Notes \/ Design = "forgets")
        /\ IF name = "none" THEN step' = "noted" /\ noted' = Notes ELSE step' = "taken" /\ UNCHANGED noted
        /\ UNCHANGED <<part, name, aside, replaced, deaths>>
\* Creating a file exclusively is one call: it fails when anybody has the name.
Reserve == /\ step = "noted"
           /\ IF name = "none" THEN name' = "empty" /\ step' = "reserved" ELSE step' = "taken" /\ UNCHANGED name
           /\ UNCHANGED <<part, aside, noted, replaced, deaths>>
Look == /\ Design = "look" /\ step = "idle" /\ part
        /\ step' = (IF name = "none" THEN "looked" ELSE "taken") /\ UNCHANGED <<part, name, aside, noted, replaced, deaths>>
\* The last look, right before the rename: the name still holds the empty file, or it is somebody else's now.
Check == /\ step = "reserved" /\ step' = (IF name = "empty" THEN "checked" ELSE "taken") /\ UNCHANGED <<part, name, aside, noted, replaced, deaths>>
Move == /\ step \in {"looked", "checked"} \/ (Design = "noCheck" /\ step = "reserved")
        /\ replaced' = (replaced \/ name \in Theirs)
        /\ name' = "ours" /\ part' = FALSE /\ step' = "moved" /\ UNCHANGED <<aside, noted, deaths>>
Clear == step = "moved" /\ step' = "done" /\ noted' = FALSE /\ UNCHANGED <<part, name, aside, replaced, deaths>>
\* The next free number in brackets.
Numbered == /\ step = "taken" /\ part' = FALSE /\ step' = "done" /\ noted' = FALSE /\ UNCHANGED <<name, aside, replaced, deaths>>

\* Another app takes a free name, with bytes or with nothing in it yet, or puts its own bytes in the empty file before
\* Maglev's last look at it. Between that look and the rename no call can stop it, so the "writer" configuration, which
\* lets it in there too, shows what is left. "sameMoment" lets it make its empty file in the moment after the note.
Other == /\ \/ name = "none" /\ name' \in {"theirs", "theirsEmpty"} \cup (IF Design = "sameMoment" /\ noted THEN {"theirsFresh"} ELSE {})
            \/ name = "empty" /\ (step # "checked" \/ Design = "writer") /\ name' = "theirs"
         /\ UNCHANGED <<part, aside, step, noted, replaced, deaths>>
Die == /\ deaths < 2 /\ step # "done" /\ deaths' = deaths + 1 /\ step' = "idle" /\ UNCHANGED <<part, name, aside, noted, replaced>>

Ours == Settle \/ Aside \/ Again \/ Found \/ Note \/ Reserve \/ Look \/ Check \/ Move \/ Clear \/ Numbered
Next == Ours \/ Other \/ Die
Spec == Init /\ [][Next]_vars /\ WF_vars(Ours)

NeverReplaces == ~replaced
BytesKept == part \/ name = "ours" \/ step = "done"
NothingLeft == step = "done" => (name # "empty" /\ ~noted)
Finishes == <>(step = "done")
====
