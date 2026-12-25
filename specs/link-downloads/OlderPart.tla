---- MODULE OlderPart ----
CONSTANT Design

\* The part an older version left. Its row has no file number, and there may be no saved record either. This version goes on
\* in that file, and may delete it, only when it is proven: the file has the row's full size and was last written before
\* this version first read the row. With a saved record the last write must also be no later than just after that record.
\* Without one the older version must have begun it, and its end must be blank. Another app's file is taken to come after
\* the older version's last save, under the time it was written, with bytes up to its end. One that carries an earlier time
\* or ends in blank space looks the same as a part and is not covered here.
VARIABLES file,    \* who wrote the file at the part's name: ours, theirs, gone (deleted)
          full,    \* it has the row's full size
          seen,    \* last written before this version first read the row
          record,  \* a saved record fits it
          near,    \* last written no later than just after that record was saved, and the row still goes by that time
          blank,   \* its end is blank and, without a record, the older version had begun it
          row,     \* waiting, running, elsewhere (a free name), over (started over), done (removed with its files)
          right,   \* the running row may delete its file at Start over
          aside,   \* what a hidden folder keeps after a copy: none, ours, theirs
          hit      \* whose files were written over or deleted
vars == <<file, full, seen, record, near, blank, row, right, aside, hit>>

Init == /\ row = "waiting" /\ right = FALSE /\ aside = "none" /\ hit = {}
        /\ full \in BOOLEAN /\ seen = TRUE /\ record \in BOOLEAN
        /\ \/ file = "ours" /\ near \in BOOLEAN /\ blank \in BOOLEAN
           \/ file = "theirs" /\ near = FALSE /\ blank = FALSE

Facts == full /\ seen /\ (IF record THEN near ELSE blank)
Proven == CASE Design = "length" -> full
            [] Design = "never" -> FALSE
            [] Design = "noTime" -> full /\ seen /\ (record \/ blank)
            [] OTHER -> Facts
\* A record whose positions are followed by blank space only is enough to go on, but not to delete at Start over.
Opens == Proven \/ (record /\ blank)

Substitute == /\ row = "waiting" /\ file = "ours" /\ file' = "theirs" /\ full' \in BOOLEAN
              /\ seen' = FALSE /\ near' = FALSE /\ blank' = FALSE
              /\ UNCHANGED <<record, row, right, aside, hit>>

\* Change link: this version saves the record again under the new link, at a new time. A part that was not proven before
\* stays so. Without a record, equal bytes are enough to make one.
LinkChanges == /\ row = "waiting" /\ record' = TRUE
               /\ near' = (Design = "linkProves" \/ Proven)
               /\ UNCHANGED <<file, full, seen, blank, row, right, aside, hit>>

Begin == /\ row = "waiting"
         /\ IF Opens THEN row' = "running" /\ right' = Proven /\ hit' = hit \cup {file} /\ UNCHANGED <<file, aside>>
            ELSE IF record THEN row' = "running" /\ aside' = file /\ file' = "ours" /\ UNCHANGED <<right, hit>>
            ELSE row' = "elsewhere" /\ UNCHANGED <<file, right, aside, hit>>
         /\ UNCHANGED <<full, seen, record, near, blank>>

Delete(may) == IF may THEN file' = "gone" /\ hit' = hit \cup {file} ELSE UNCHANGED <<file, hit>>

StartOver == /\ row \in {"waiting", "running"} /\ row' = "over"
             /\ Delete(Design # "keepsOld" /\ (IF row = "waiting" THEN Proven ELSE right))
             /\ UNCHANGED <<full, seen, record, near, blank, right, aside>>

Remove == /\ row \in {"waiting", "running"} /\ row' = "done"
          /\ LET own == row = "running" \/ Opens
                 all == Design = "cleansAll" /\ aside # "none" IN
             /\ file' = (IF own THEN "gone" ELSE file)
             /\ aside' = (IF all THEN "none" ELSE aside)
             /\ hit' = hit \cup (IF own THEN {file} ELSE {}) \cup (IF all THEN {aside} ELSE {})
          /\ UNCHANGED <<full, seen, record, near, blank, right>>

Next == Substitute \/ LinkChanges \/ Begin \/ StartOver \/ Remove
Spec == Init /\ [][Next]_vars

\* Another app's file is never written over or deleted.
OnlyOurs == "theirs" \notin hit
\* A part that is proven goes on where it is.
InPlace == (row = "elsewhere" \/ aside = "ours") => ~Facts
\* A part that is proven doesn't stay behind.
NothingLeft == row \in {"over", "done"} => ~(file = "ours" /\ Facts)
====
