---- MODULE SubtitleName ----
EXTENDS Naturals
CONSTANT Design
\* A fetched subtitle goes beside its finished video. The person can have one of that name, change Maglev's by hand, or put one
\* there at any moment, and Maglev can end between any two steps, twice.
\* name: what is at the subtitle's own name. other: what is at the next one, which keeps the language ending. A changed one is
\* the person's. note: the name this download noted before it wrote, with a sum of the bytes. row: "waits" for
\* its subtitle, has it ("done"), or was removed with its files ("gone"). harm: a subtitle of the person was replaced or deleted.
VARIABLES name, other, note, row, harm, stops
vars == <<name, other, note, row, harm, stops>>
Init == name \in {"free", "theirs"} /\ other = "free" /\ note = "none" /\ row = "waits" /\ harm = FALSE /\ stops = 0

Appears == name = "free" /\ name' = "theirs" /\ UNCHANGED <<other, note, row, harm, stops>>
Changed == name = "ours" /\ name' = "theirs" /\ UNCHANGED <<other, note, row, harm, stops>>
\* Without a note on disk an end forgets what was written.
Ended == stops < 2 /\ stops' = stops + 1 /\ note' = (IF row # "waits" \/ Design # "unnoted" THEN note ELSE "none")
         /\ UNCHANGED <<name, other, row, harm>>

There == (note = "first" /\ name = "ours") \/ (note = "next" /\ other = "ours")
Free == IF note = "first" THEN name = "free" ELSE other = "free"
Going == row = "waits"
Note == Going /\ ~There /\ (note = "none" \/ ~Free)
        /\ note' = (IF name = "free" \/ Design = "replaces" THEN "first" ELSE "next") /\ note' # note
        /\ UNCHANGED <<name, other, row, harm, stops>>
Write == Going /\ note # "none" /\ ~There /\ (Free \/ Design = "replaces")
         /\ harm' = (harm \/ (note = "first" /\ name = "theirs"))
         /\ name' = (IF note = "first" THEN "ours" ELSE name) /\ other' = (IF note = "next" THEN "ours" ELSE other)
         /\ UNCHANGED <<note, row, stops>>
Save == Going /\ There /\ row' = "done" /\ UNCHANGED <<name, other, note, harm, stops>>
Remove == row # "gone" /\ row' = "gone"
          /\ harm' = (harm \/ (Design = "byname" /\ note = "first" /\ name = "theirs"))
          /\ name' = (IF note = "first" /\ (name = "ours" \/ Design = "byname") THEN "free" ELSE name)
          /\ other' = (IF note = "next" THEN "free" ELSE other)
          /\ UNCHANGED <<note, stops>>
Work == Note \/ Write \/ Save
Next == Appears \/ Changed \/ Ended \/ Remove \/ Work \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

\* A subtitle of the person is never replaced or deleted, also when it began as Maglev's.
TheirsStays == ~harm
\* One download leaves one subtitle of a language.
OnlyOne == ~(name = "ours" /\ other = "ours")
Ends == <>(row # "waits")
====
