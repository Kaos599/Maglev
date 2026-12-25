---- MODULE CardNames ----
EXTENDS Naturals, Sequences
CONSTANT Design
\* One torrent with two files whose names a card can't hold ("a?" and "a*"), and which become one name when they are cleaned.
\* It is added to the phone or to the card, and moved between them. Maglev can stop at any step, and an update can bring
\* another rule for the clean names.
\* A name is <<rule, n>>: <<"torrent", f>> is the torrent's own name of file f, any other rule is a cleaned one.
\* at: the folder in the torrent's row. record: the saved names for each folder, <<>> for none. disk: <<folder, name, file>>.
\* step: new, make, late (made, and the names not saved yet), move or idle. goal, names: what the running step decided.
VARIABLES at, record, disk, rule, step, goal, names, refused
vars == <<at, record, disk, rule, step, goal, names, refused>>
Files == 1..2
Folders == {"phone", "card"}
Own == <<<<"torrent", 1>>, <<"torrent", 2>>>>
Init == /\ at = "none" /\ record = [f \in Folders |-> <<>>] /\ disk = {} /\ rule = "first" /\ step = "new" /\ goal = "none"
        /\ names = Own /\ refused = FALSE

\* Rejected "own": the names go to the card as they are. "everywhere": cleaned on the phone too. "one": two names may become one.
Decide(folder) == IF Design = "own" \/ (folder = "phone" /\ Design # "everywhere") THEN Own
                  ELSE [f \in Files |-> <<rule, IF Design = "one" THEN 1 ELSE f>>]
\* What every part of Maglev uses. Rejected "again": works the names out each time.
Names(folder) == IF Design = "again" THEN Decide(folder) ELSE IF record[folder] = <<>> THEN Own ELSE record[folder]
Holds(folder, name) == folder = "phone" \/ name[1] # "torrent"
Placed(folder, ns) == {<<folder, ns[f], f>> : f \in Files}
\* Rejected "replaces": one record, whatever the folder, so the names for the old folder are gone before the move is over.
Save(folder, ns) == record' = [f \in Folders |-> IF f = folder \/ Design = "replaces" THEN ns ELSE record[f]]

\* Rejected "late": the names are saved once the files are there.
Add == /\ step = "new" /\ step' = "make" /\ goal' \in Folders /\ names' = Decide(goal')
       /\ (IF Design = "late" THEN UNCHANGED record ELSE Save(goal', names')) /\ UNCHANGED <<at, disk, rule, refused>>
Make == /\ step = "make" /\ UNCHANGED <<record, rule, goal, names>>
        /\ IF \A f \in Files : Holds(goal, names[f])
           THEN /\ disk' = Placed(goal, names) /\ at' = goal /\ step' = (IF Design = "late" THEN "late" ELSE "idle") /\ UNCHANGED refused
           ELSE refused' = TRUE /\ step' = "idle" /\ UNCHANGED <<at, disk>>
SaveLate == step = "late" /\ step' = "idle" /\ Save(goal, names) /\ UNCHANGED <<at, disk, rule, goal, names, refused>>
Move == /\ step = "idle" /\ at # "none" /\ step' = "move" /\ goal' \in Folders \ {at} /\ names' = Decide(goal')
        /\ Save(goal', names') /\ UNCHANGED <<at, disk, rule, refused>>
\* The files are in the new folder, and the row names it.
Switch == /\ step = "move" /\ step' = "idle" /\ disk' = Placed(goal, names) /\ at' = goal
          /\ UNCHANGED <<record, rule, goal, names, refused>>
\* The move fails, and the files are back where they were.
Back == step = "move" /\ step' = "idle" /\ UNCHANGED <<at, record, disk, rule, goal, names, refused>>
\* Maglev ends before the names are saved.
Stop == step = "late" /\ step' = "idle" /\ UNCHANGED <<at, record, disk, rule, goal, names, refused>>
Update == rule = "first" /\ step = "idle" /\ rule' = "second" /\ UNCHANGED <<at, record, disk, step, goal, names, refused>>

Next == Add \/ Make \/ SaveLate \/ Move \/ Switch \/ Back \/ Stop \/ Update \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars

Loaded == step = "idle" /\ at # "none"
\* The torrent can be added to every folder.
Taken == ~refused
\* Every file is looked for where it is.
Found == Loaded => \A f \in Files : <<at, Names(at)[f], f>> \in disk
Apart == Loaded => Names(at)[1] # Names(at)[2]
PhoneKeeps == Loaded /\ at = "phone" => Names(at) = Own
====
