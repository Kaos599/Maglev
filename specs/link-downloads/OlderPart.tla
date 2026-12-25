---- MODULE OlderPart ----
CONSTANT Design

\* The part an older version left. Its row has no file number, and there may be no saved record either. This version goes on
\* in that file only when it is proven: the file has the row's full size and was last written before this version first
\* read the row. Another app's file from before that is taken to differ in length or to have bytes up to its end.
VARIABLES file,         \* who wrote the file at the part's name: ours, theirs
          full,         \* it has the row's full size
          seen,         \* last written before this version first read the row
          record,       \* a saved record fits it
          row,          \* waiting, running, elsewhere (a free name), done (finished or removed with its files)
          aside,        \* what a hidden folder keeps after a copy: none, ours, theirs
          asideProven,  \* the same proof, for that file
          hit           \* whose files were written over or deleted
vars == <<file, full, seen, record, row, aside, asideProven, hit>>

Waiting == /\ row = "waiting" /\ aside = "none" /\ asideProven = FALSE /\ record \in BOOLEAN /\ seen = TRUE
           /\ \/ file = "ours" /\ full \in BOOLEAN
              \/ file = "theirs" /\ full = FALSE
\* An earlier try of this version copied the part and kept the first one aside.
Copied == /\ row = "running" /\ aside = "ours" /\ asideProven = TRUE /\ record = TRUE /\ seen = TRUE
          /\ file = "ours" /\ full = TRUE
Init == hit = {} /\ (Waiting \/ Copied)

Proven == CASE Design = "length" -> full
            [] Design = "never" -> FALSE
            [] OTHER -> full /\ seen

Substitute == /\ row = "waiting" /\ file = "ours" /\ file' = "theirs" /\ full' \in BOOLEAN /\ seen' = FALSE
              /\ UNCHANGED <<record, row, aside, asideProven, hit>>

Begin == /\ row = "waiting"
         /\ IF Proven THEN row' = "running" /\ hit' = hit \cup {file} /\ UNCHANGED <<file, aside, asideProven>>
            ELSE IF record THEN /\ row' = "running" /\ aside' = file /\ asideProven' = (full /\ seen) /\ file' = "ours"
                                /\ UNCHANGED hit
            ELSE row' = "elsewhere" /\ UNCHANGED <<file, aside, asideProven, hit>>
         /\ UNCHANGED <<full, seen, record>>

Cleans == aside # "none" /\ Design # "keepsCopy" /\ (asideProven \/ Design = "cleansAll")
\* The finish of a running download, or Remove with its files.
End == /\ row \in {"waiting", "running"} /\ row' = "done"
       /\ hit' = hit \cup (IF row = "running" \/ Proven THEN {file} ELSE {}) \cup (IF Cleans THEN {aside} ELSE {})
       /\ aside' = (IF Cleans THEN "none" ELSE aside)
       /\ UNCHANGED <<file, full, seen, record, asideProven>>

Next == Substitute \/ Begin \/ End
Spec == Init /\ [][Next]_vars

\* Another app's file is never written over or deleted.
OnlyOurs == "theirs" \notin hit
\* A part that is proven goes on where it is.
InPlace == row = "elsewhere" => ~(file = "ours" /\ full /\ seen)
\* No proven copy stays in a hidden folder.
NothingHidden == row = "done" => ~(aside # "none" /\ asideProven)
====
