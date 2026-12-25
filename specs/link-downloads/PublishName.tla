---- MODULE PublishName ----
EXTENDS Naturals
CONSTANT Design

\* A finished part file takes its final name on storage that has neither hard links nor a rename that refuses to replace.
\* Another app can make a file with the same name at any point, and Android can close Maglev between any two calls.
VARIABLES part,     \* TRUE while the download's bytes are still under the part name
          name,     \* what has the wanted name: none, empty (reserved by Maglev), ours, theirs, theirsEmpty
          step,     \* idle, noted, reserved, checked, moved, looked, taken, done
          noted,    \* a hidden note says which name Maglev is about to reserve
          replaced, \* another app's file was lost
          deaths
vars == <<part, name, step, noted, replaced, deaths>>

Notes == Design \in {"reserve", "noCheck", "writer", "noTime"}

Init == part = TRUE /\ name = "none" /\ step = "idle" /\ noted = FALSE /\ replaced = FALSE /\ deaths = 0

\* A note from a try that was cut off is settled first. The empty file it names goes only when it was made in the moment
\* after the note, which is what "empty" stands for here. "noTime" takes any empty file at that name for Maglev's own.
Settle == /\ step = "idle" /\ noted
          /\ LET own == name = "empty" \/ (Design = "noTime" /\ name = "theirsEmpty")
             IN /\ name' = (IF own THEN "none" ELSE name)
                /\ replaced' = (replaced \/ (own /\ name = "theirsEmpty"))
          /\ noted' = FALSE /\ UNCHANGED <<part, step, deaths>>
\* Closed after the move: the file is found under its final name.
Found == step = "idle" /\ ~noted /\ ~part /\ step' = "done" /\ UNCHANGED <<part, name, noted, replaced, deaths>>
\* The name is free, so it is written down before it is reserved. "forgets" writes nothing down.
Note == /\ step = "idle" /\ ~noted /\ part /\ (Notes \/ Design = "forgets")
        /\ IF name = "none" THEN step' = "noted" /\ noted' = Notes ELSE step' = "taken" /\ UNCHANGED noted
        /\ UNCHANGED <<part, name, replaced, deaths>>
\* Creating a file exclusively is one call: it fails when anybody has the name.
Reserve == /\ step = "noted"
           /\ IF name = "none" THEN name' = "empty" /\ step' = "reserved" ELSE step' = "taken" /\ UNCHANGED name
           /\ UNCHANGED <<part, noted, replaced, deaths>>
Look == /\ Design = "look" /\ step = "idle" /\ part
        /\ step' = (IF name = "none" THEN "looked" ELSE "taken") /\ UNCHANGED <<part, name, noted, replaced, deaths>>
\* The last look, right before the rename: the name still holds the empty file, or it is somebody else's now.
Check == /\ step = "reserved" /\ step' = (IF name = "empty" THEN "checked" ELSE "taken") /\ UNCHANGED <<part, name, noted, replaced, deaths>>
Move == /\ step \in {"looked", "checked"} \/ (Design = "noCheck" /\ step = "reserved")
        /\ replaced' = (replaced \/ name \in {"theirs", "theirsEmpty"})
        /\ name' = "ours" /\ part' = FALSE /\ step' = "moved" /\ UNCHANGED <<noted, deaths>>
Clear == step = "moved" /\ step' = "done" /\ noted' = FALSE /\ UNCHANGED <<part, name, replaced, deaths>>
\* The next free number in brackets.
Numbered == /\ step = "taken" /\ part' = FALSE /\ step' = "done" /\ noted' = FALSE /\ UNCHANGED <<name, replaced, deaths>>

\* Another app takes a free name, with bytes or with nothing in it yet, or puts its own bytes in the empty file before
\* Maglev's last look at it. Between that look and the rename no call can stop it, so the "writer" configuration, which
\* lets it in there too, shows what is left.
Other == /\ \/ name = "none" /\ name' \in {"theirs", "theirsEmpty"}
            \/ name = "empty" /\ (step # "checked" \/ Design = "writer") /\ name' = "theirs"
         /\ UNCHANGED <<part, step, noted, replaced, deaths>>
Die == /\ deaths < 2 /\ step # "done" /\ deaths' = deaths + 1 /\ step' = "idle" /\ UNCHANGED <<part, name, noted, replaced>>

Ours == Settle \/ Found \/ Note \/ Reserve \/ Look \/ Check \/ Move \/ Clear \/ Numbered
Next == Ours \/ Other \/ Die
Spec == Init /\ [][Next]_vars /\ WF_vars(Ours)

NeverReplaces == ~replaced
BytesKept == part \/ name = "ours" \/ step = "done"
NothingLeft == step = "done" => (name # "empty" /\ ~noted)
Finishes == <>(step = "done")
====
