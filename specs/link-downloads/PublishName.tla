---- MODULE PublishName ----
EXTENDS Naturals
CONSTANT Design

\* A finished part file takes its final name on storage that has neither hard links nor a rename that refuses to replace.
\* Another app can make a file with the same name at any point, and Android can close Maglev between any two calls.
VARIABLES part,     \* TRUE while the download's bytes are still under the part name
          name,     \* what has the wanted name: none, empty (reserved by Maglev), ours, theirs
          step,     \* idle, looked, reserved, checked, taken, done
          replaced, \* another app's file was lost
          deaths
vars == <<part, name, step, replaced, deaths>>

Init == part = TRUE /\ name = "none" /\ step = "idle" /\ replaced = FALSE /\ deaths = 0

\* Creating a file exclusively is one call: it fails when anybody has the name.
Reserve == /\ Design \in {"reserve", "noCheck", "writer"} /\ step = "idle"
           /\ IF name = "none" THEN name' = "empty" /\ step' = "reserved" ELSE step' = "taken" /\ UNCHANGED name
           /\ UNCHANGED <<part, replaced, deaths>>
Look == /\ Design = "look" /\ step = "idle"
        /\ step' = (IF name = "none" THEN "looked" ELSE "taken") /\ UNCHANGED <<part, name, replaced, deaths>>
\* The last look, right before the rename: the name still holds the empty file, or it is somebody else's now.
Check == /\ step = "reserved" /\ step' = (IF name = "empty" THEN "checked" ELSE "taken") /\ UNCHANGED <<part, name, replaced, deaths>>
Move == /\ step \in {"looked", "checked"} \/ (Design = "noCheck" /\ step = "reserved")
        /\ replaced' = (name = "theirs") /\ name' = "ours" /\ part' = FALSE /\ step' = "done" /\ UNCHANGED deaths
\* The next free number in brackets.
Numbered == /\ step = "taken" /\ part' = FALSE /\ step' = "done" /\ UNCHANGED <<name, replaced, deaths>>

\* Another app takes a free name, or puts its own bytes in the empty file before Maglev's last look at it. Between that
\* look and the rename no call can stop it, so the "writer" configuration, which lets it in there too, shows what is left.
Other == /\ \/ name = "none"
            \/ name = "empty" /\ step # "checked"
            \/ name = "empty" /\ Design = "writer"
         /\ name' = "theirs" /\ UNCHANGED <<part, step, replaced, deaths>>
Die == /\ deaths < 1 /\ step # "done" /\ deaths' = deaths + 1 /\ step' = "idle" /\ UNCHANGED <<part, name, replaced>>

Next == Reserve \/ Look \/ Check \/ Move \/ Numbered \/ Other \/ Die
Spec == Init /\ [][Next]_vars /\ WF_vars(Reserve \/ Look \/ Check \/ Move \/ Numbered)

NeverReplaces == ~replaced
BytesKept == part \/ step = "done"
Finishes == <>(step = "done")
====
