---- MODULE FileProof ----
EXTENDS Naturals
CONSTANT Design

\* Whether Remove may delete the file at a torrent's name. Maglev remembers what the file looked like after its own last
\* write. When all of that still matches, the file goes. When only the change time moved, it can have been the system, which
\* touches no byte, or an edit that put the modification time back. Then the torrent's piece hashes decide. An open
\* descriptor keeps the inode number from going to another file.
VARIABLES node,     \* the inode number of the file at the name
          written,  \* its modification time
          stamped,  \* its change time. Nobody can put this one back.
          whose,    \* ours, or foreign once someone edited or replaced it
          bytes,    \* same as in the torrent, or other
          complete, \* every piece of the file is there, and so are the neighbours it shares one with
          held,     \* Maglev has the file open
          again,    \* it was closed and opened again
          proof,    \* what Maglev remembers
          sure,     \* FALSE once the change time moved alone, until the hashes say the bytes are right
          seen,     \* what the file looked like before its bytes were read for the hashes
          read,     \* no, asked, good, bad: where that read stands
          answer    \* none, deleted, refused
vars == <<node, written, stamped, whose, bytes, complete, held, again, proof, sure, seen, read, answer>>
Max == 3
Nodes == {1, 2}

Nothing == [node |-> 0, written |-> 0, stamped |-> 0]
Now == [node |-> node, written |-> written, stamped |-> stamped]
Versions == [node : 0..2, written : 0..Max, stamped : 0..Max]

TypeOK == /\ node \in Nodes /\ written \in 0..Max /\ stamped \in 0..Max
          /\ whose \in {"ours", "foreign"} /\ bytes \in {"same", "other"} /\ complete \in BOOLEAN
          /\ held \in BOOLEAN /\ again \in BOOLEAN /\ proof \in Versions /\ sure \in BOOLEAN /\ seen \in Versions
          /\ read \in {"no", "asked", "good", "bad"} /\ answer \in {"none", "deleted", "refused"}

Init == /\ node = 1 /\ written = 0 /\ stamped = 0 /\ whose = "ours" /\ bytes = "same" /\ complete \in BOOLEAN
        /\ held = TRUE /\ again = FALSE /\ proof = [node |-> 1, written |-> 0, stamped |-> 0] /\ sure = TRUE
        /\ seen = Nothing /\ read = "no" /\ answer = "none"

\* The designs that ask the hashes. The others decide by what the file looks like.
Hashes == Design \in {"hashes", "lateLook", "writeForgets", "reopenBlind"}

Exact == proof = Now

\* Nothing but the change time may differ, and that only while the file is open.
Matches ==
    /\ proof.node = node
    /\ (Design # "inodeOnly" => proof.written = written)
    /\ CASE Design = "everyStamp" -> proof.stamped = stamped
         [] Design \in {"noStamp", "inodeOnly"} -> TRUE
         [] OTHER -> (held \/ proof.stamped = stamped)

MayDelete == Matches /\ (Hashes => (sure /\ Exact))

CanChange == answer = "none" /\ stamped < Max

\* A write that starts from a file that no longer matches ends the proof for good. One that starts from a file whose change
\* time moved goes on, and the bytes still have to be proved.
OurWrite == /\ CanChange /\ held /\ written < Max
            /\ written' = written + 1 /\ stamped' = stamped + 1
            /\ proof' = (IF Matches THEN [node |-> node, written |-> written + 1, stamped |-> stamped + 1] ELSE Nothing)
            /\ sure' = (sure /\ (Design = "writeForgets" \/ Exact))
            /\ UNCHANGED <<node, whose, bytes, complete, held, again, seen, read, answer>>

\* The system sets the change time and touches nothing else.
SystemStamps == /\ CanChange /\ stamped' = stamped + 1
                /\ UNCHANGED <<node, written, whose, bytes, complete, held, again, proof, sure, seen, read, answer>>

\* Someone writes other bytes of the same length, and may put the modification time back.
Edit == /\ CanChange /\ written' \in {written, written + 1} /\ written' <= Max
        /\ stamped' = stamped + 1 /\ whose' = "foreign" /\ bytes' = "other"
        /\ UNCHANGED <<node, complete, held, again, proof, sure, seen, read, answer>>

\* Another file takes the name, such as a copy, with the same bytes and the old modification time or with others. It gets
\* the old inode number only when nothing holds the old file.
Replace == /\ CanChange /\ whose = "ours" /\ whose' = "foreign" /\ bytes' \in {"same", "other"}
           /\ node' \in (IF held THEN Nodes \ {node} ELSE Nodes)
           /\ written' \in written..Max /\ stamped' = stamped + 1
           /\ UNCHANGED <<complete, held, again, proof, sure, seen, read, answer>>

\* The torrent stopped with an error and its files are closed.
LetGo == /\ answer = "none" /\ held /\ held' = FALSE
         /\ proof' = (IF Matches THEN Now ELSE Nothing)
         /\ sure' = (sure /\ Exact)
         /\ UNCHANGED <<node, written, stamped, whose, bytes, complete, again, seen, read, answer>>

\* The file at the name is opened again. It can be another one, so the proof stays only when all of it matches.
Reopen == /\ answer = "none" /\ ~held /\ held' = TRUE /\ again' = TRUE
          /\ proof' = (IF Design = "reopenBlind" \/ Exact THEN proof ELSE Nothing)
          /\ UNCHANGED <<node, written, stamped, whose, bytes, complete, sure, seen, read, answer>>

\* Only the change time moved. Note what the file looks like now, before the first byte is read.
StartProof == /\ Hashes /\ answer = "none" /\ read = "no" /\ Matches /\ ~MayDelete
              /\ proof' = Now /\ sure' = FALSE /\ seen' = Now /\ read' = "asked"
              /\ UNCHANGED <<node, written, stamped, whose, bytes, complete, held, again, answer>>

\* An open file is read through its descriptor, so after a Replace that still gives the old bytes. A closed one is opened
\* by its name, and read only if it is the file that was noted.
ReadBytes == /\ answer = "none" /\ read = "asked"
             /\ read' = (IF /\ complete
                            /\ bytes = "same" \/ (held /\ proof.node # node)
                            /\ held \/ Exact
                         THEN "good" ELSE "bad")
             /\ UNCHANGED <<node, written, stamped, whose, bytes, complete, held, again, proof, sure, seen, answer>>

\* The right bytes count only if the file still looks as it did before the read. Otherwise it is read again.
FinishProof == /\ answer = "none" /\ read \in {"good", "bad"} /\ read' = "no" /\ seen' = Nothing
               /\ answer' = (IF read = "bad" THEN "refused" ELSE "none")
               /\ IF read = "good" /\ (Design = "lateLook" \/ (proof = seen /\ Exact))
                  THEN proof' = Now /\ sure' = TRUE
                  ELSE UNCHANGED <<proof, sure>>
               /\ UNCHANGED <<node, written, stamped, whose, bytes, complete, held, again>>

\* A file that still needs the hashes waits for them.
Remove == /\ answer = "none" /\ read = "no" /\ (Hashes /\ Matches => MayDelete)
          /\ answer' = (IF MayDelete THEN "deleted" ELSE "refused")
          /\ UNCHANGED <<node, written, stamped, whose, bytes, complete, held, again, proof, sure, seen, read>>

Next == \/ OurWrite \/ SystemStamps \/ Edit \/ Replace \/ LetGo \/ Reopen
        \/ StartProof \/ ReadBytes \/ FinishProof \/ Remove
Spec == Init /\ [][Next]_vars

\* A file someone else changed or put there is never deleted.
ForeignStays == answer = "deleted" => whose = "ours"
\* Maglev's own complete file goes while it has been open all along, as it is for every torrent without an error.
OursGoes == (answer = "refused" /\ held /\ ~again /\ complete) => whose = "foreign"
====
