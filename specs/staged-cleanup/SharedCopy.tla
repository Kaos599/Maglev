---------------------------- MODULE SharedCopy ----------------------------
CONSTANT Design
Torrents == {"a", "b"}

\* Two torrents have the same file at the same path. The first saves it. The second finds the bytes there and saves nothing.
\* Once a torrent's file is saved, its copy on the phone can be freed, so the saved file can be the only one left.
VARIABLES listed,  \* torrents in the list
          uses,    \* torrents whose record names the saved file
          right,   \* who may delete it: a torrent, or none
          file,    \* present or gone
          asked    \* the last removal with files that found nobody else using the file has not finished with it
vars == <<listed, uses, right, file, asked>>

Init == listed = Torrents /\ uses = {} /\ right = "none" /\ file = "gone" /\ asked = FALSE

Save(t) == /\ t \in listed /\ t \notin uses /\ uses' = uses \cup {t}
           /\ right' = IF file = "gone" THEN t ELSE right
           /\ file' = "present" /\ asked' = FALSE /\ UNCHANGED listed

\* The cleanup reservation keeps a copy from starting during a removal, so this is one step.
RemoveWithFiles(t) ==
    /\ t \in listed /\ listed' = listed \ {t} /\ uses' = uses \ {t}
    /\ LET others == uses \ {t}
           mine == right = t
       IN IF mine /\ (others = {} \/ Design = "alone")
             THEN file' = "gone" /\ right' = "none" /\ asked' = FALSE
             ELSE /\ UNCHANGED file
                  /\ right' = IF mine THEN (IF Design = "dropRight" THEN "none" ELSE CHOOSE o \in others : TRUE) ELSE right
                  /\ asked' = (others = {} /\ file = "present")

Next == \E t \in Torrents : Save(t) \/ RemoveWithFiles(t)
Spec == Init /\ [][Next]_vars

\* A torrent that says its file is saved still has it.
StillThere == uses # {} => file = "present"
\* Removing every torrent with its files removes the file Maglev made.
NothingLeft == ~asked
=============================================================================
