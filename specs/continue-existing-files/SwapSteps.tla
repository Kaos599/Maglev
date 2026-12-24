---- MODULE SwapSteps ----
EXTENDS Naturals
CONSTANT Design

\* The end of one file's take-over on storage where taking a name is two calls: reserve it with an empty file, then rename
\* over that file. Maglev holds a complete copy when this starts. Android can close it between any two steps, twice.
VARIABLES real,    \* what has the real name: orig, none, empty (reserved by Maglev), copy, theirs (another app's new file)
          copy,    \* where the complete copy is: temp, placed, beside, dropped
          jr,      \* the saved step: copied, deleting, gone, done
          on,      \* Maglev runs
          held,    \* the name was reserved in this run and the rename comes next
          stops, others
vars == <<real, copy, jr, on, held, stops, others>>

Init == /\ real = "orig" /\ copy = "temp" /\ jr = "copied" /\ on = TRUE /\ held = FALSE /\ stops = 0 /\ others = 0

Working == on /\ copy = "temp"

\* The run. The look at the original, by its size, date and ends, and the delete follow each other.
SaveDeleting == /\ Working /\ jr = "copied" /\ real = "orig" /\ jr' = "deleting" /\ UNCHANGED <<real, copy, on, held, stops, others>>
Delete == /\ Working /\ jr = "deleting" /\ real = "orig" /\ real' = "none" /\ UNCHANGED <<copy, jr, on, held, stops, others>>
SaveGone == /\ Working /\ jr = "deleting" /\ real # "orig" /\ ~held /\ jr' = "gone" /\ UNCHANGED <<real, copy, on, held, stops, others>>
\* The name holds something that isn't the original any more. The rejected design drops the copy for any file there.
DropChanged == /\ Working /\ jr = "copied" /\ real \in {"empty", "theirs"}
               /\ IF real = "empty" /\ Design = "sized" THEN real' = "copy" /\ copy' = "placed" ELSE copy' = "dropped" /\ UNCHANGED real
               /\ jr' = "done" /\ UNCHANGED <<on, held, stops, others>>

Reserve == /\ Working /\ jr = "gone" /\ real = "none" /\ real' = "empty" /\ held' = TRUE
           /\ UNCHANGED <<copy, jr, on, stops, others>>
Rename == /\ Working /\ held /\ real = "empty" /\ real' = "copy" /\ copy' = "placed" /\ jr' = "done" /\ held' = FALSE
          /\ UNCHANGED <<on, stops, others>>
Beside == /\ Working /\ jr = "gone" /\ ~held /\ real = "theirs" /\ copy' = "beside" /\ jr' = "done"
          /\ UNCHANGED <<real, on, held, stops, others>>

Stop == /\ on /\ jr # "done" /\ stops < 2 /\ stops' = stops + 1 /\ on' = FALSE /\ held' = FALSE
        /\ UNCHANGED <<real, copy, jr, others>>

\* The next start. It can be stopped too: placing the copy at a free name is the two steps above again, under "gone".
Start == /\ ~on /\ on' = TRUE
         /\ IF real = "empty" /\ Design = "sized"
              THEN real' = "copy" /\ copy' = "placed" /\ jr' = "done"
            ELSE IF jr = "deleting" /\ (real = "orig" \/ (Design = "name" /\ real # "none"))
              THEN jr' = "copied" /\ UNCHANGED <<real, copy>>
            ELSE IF jr = "gone" /\ real = "empty"
              THEN copy' = "beside" /\ jr' = "done" /\ UNCHANGED real
            ELSE IF jr = "deleting"
              THEN \/ jr' = "gone" /\ UNCHANGED <<real, copy>>
                   \* The saved step stays while the name is reserved, so a stop finds "deleting" beside an empty file.
                   \/ real = "none" /\ real' = "empty" /\ UNCHANGED <<copy, jr>>
            ELSE UNCHANGED <<real, copy, jr>>
         /\ held' = (jr' = "deleting" /\ real' = "empty")
         /\ UNCHANGED <<stops, others>>

\* Removing the torrent straightens the record first and then drops the copy of an original that is still there.
Remove == /\ Working /\ jr = "copied" /\ ~held
          /\ \/ real = "orig" /\ copy' = "dropped"
             \/ real \in {"empty", "theirs"} /\ Design = "name" /\ copy' = "dropped"
          /\ jr' = "done" /\ UNCHANGED <<real, on, held, stops, others>>

\* Another app makes a new file while the name is free. It leaves a taken name alone.
Other == /\ others = 0 /\ real = "none" /\ real' = "theirs" /\ others' = 1 /\ UNCHANGED <<copy, jr, on, held, stops>>

Next == SaveDeleting \/ Delete \/ SaveGone \/ DropChanged \/ Reserve \/ Rename \/ Beside \/ Stop \/ Start \/ Remove \/ Other
Spec == Init /\ [][Next]_vars /\ WF_vars(Start) /\ WF_vars(SaveDeleting \/ Delete \/ SaveGone \/ DropChanged \/ Reserve \/ Rename \/ Beside)

\* The bytes are at the real name or in a copy, at every moment.
BytesKept == copy # "dropped" \/ real = "orig"
TheirsKept == [][real = "theirs" => real' = "theirs"]_real
Settles == <>(jr = "done")
====
