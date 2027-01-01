---- MODULE FileProof ----
EXTENDS Naturals
CONSTANT Design

\* Whether Remove may delete the file at a torrent's name. Maglev remembers what the file looked like after its own last
\* write, and deletes only a file that still looks like that. An open descriptor keeps the inode number from going to another
\* file. The system can set a file's change time without touching its bytes, at any moment.
VARIABLES node,     \* the inode number of the file at the name
          written,  \* its modification time
          stamped,  \* its change time
          whose,    \* ours, or foreign once someone edited or replaced it
          held,     \* Maglev has the file open
          again,    \* it was closed and opened again
          proof,    \* what Maglev remembers
          answer    \* none, deleted, refused
vars == <<node, written, stamped, whose, held, again, proof, answer>>
Max == 3
Nodes == {1, 2}

Nothing == [node |-> 0, written |-> 0, stamped |-> 0]
Now == [node |-> node, written |-> written, stamped |-> stamped]

TypeOK == /\ node \in Nodes /\ written \in 0..Max /\ stamped \in 0..Max
          /\ whose \in {"ours", "foreign"} /\ held \in BOOLEAN /\ again \in BOOLEAN
          /\ proof \in [node : 0..2, written : 0..Max, stamped : 0..Max]
          /\ answer \in {"none", "deleted", "refused"}

Init == /\ node = 1 /\ written = 0 /\ stamped = 0 /\ whose = "ours" /\ held = TRUE /\ again = FALSE
        /\ proof = [node |-> 1, written |-> 0, stamped |-> 0] /\ answer = "none"

Matches ==
    /\ proof.node = node
    /\ (Design # "inodeOnly" => proof.written = written)
    /\ CASE Design = "everyStamp" -> proof.stamped = stamped
         [] Design \in {"contents", "reopenBlind"} -> (held \/ proof.stamped = stamped)
         [] OTHER -> TRUE

CanChange == answer = "none" /\ stamped < Max

\* A write that starts from a file that no longer matches ends the proof for good.
OurWrite == /\ CanChange /\ held /\ whose = "ours" /\ written < Max
            /\ written' = written + 1 /\ stamped' = stamped + 1
            /\ proof' = (IF Matches THEN [node |-> node, written |-> written + 1, stamped |-> stamped + 1] ELSE Nothing)
            /\ UNCHANGED <<node, whose, held, again, answer>>

\* The media scanner notes what kind of file it is.
SystemStamps == CanChange /\ stamped' = stamped + 1 /\ UNCHANGED <<node, written, whose, held, again, proof, answer>>

Edit == /\ CanChange /\ written < Max /\ written' = written + 1 /\ stamped' = stamped + 1 /\ whose' = "foreign"
        /\ UNCHANGED <<node, held, again, proof, answer>>

\* A copy can keep the old modification time. It gets the old inode number only when nothing holds the old file.
Replace == /\ CanChange /\ whose = "ours" /\ whose' = "foreign"
           /\ node' \in (IF held THEN Nodes \ {node} ELSE Nodes)
           /\ written' \in written..Max /\ stamped' = stamped + 1
           /\ UNCHANGED <<held, again, proof, answer>>

\* The torrent stopped with an error and its files are closed.
LetGo == /\ answer = "none" /\ held /\ held' = FALSE
         /\ proof' = (IF Matches THEN Now ELSE Nothing)
         /\ UNCHANGED <<node, written, stamped, whose, again, answer>>

\* The file at the name is opened again. It can be another one, so the proof stays only when all of it matches.
Reopen == /\ answer = "none" /\ ~held /\ held' = TRUE /\ again' = TRUE
          /\ proof' = (IF Design = "reopenBlind" \/ Matches THEN proof ELSE Nothing)
          /\ UNCHANGED <<node, written, stamped, whose, answer>>

Remove == /\ answer = "none" /\ answer' = (IF Matches THEN "deleted" ELSE "refused")
          /\ UNCHANGED <<node, written, stamped, whose, held, again, proof>>

Next == OurWrite \/ SystemStamps \/ Edit \/ Replace \/ LetGo \/ Reopen \/ Remove
Spec == Init /\ [][Next]_vars

\* A file someone else changed or put there is never deleted.
ForeignStays == answer = "deleted" => whose = "ours"
\* Maglev's own file goes while it has been open all along, as it is for every torrent without an error.
OursGoes == (answer = "refused" /\ held /\ ~again) => whose = "foreign"
====
