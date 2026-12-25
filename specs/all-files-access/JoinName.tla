---- MODULE JoinName ----
EXTENDS Naturals
CONSTANT Design
\* A video whose picture and sound are joined, or a sound that is copied out. That takes minutes, and another file can come to
\* the video's name at any moment. Maglev can end between any two steps, twice.
\* name: what is at the video's own name. other: what is at the next free one. result: the finished join, under a name that only
\* this download has. note: written before the join starts, and says that the file there is Maglev's. pick: the name the engine
\* chose and saved. parts: the downloaded parts are there. A sound with no room for a copy is moved, so its part is the result.
\* job: what runs, gone when Maglev ends. row: the saved row. at: the name in a finished row. harm: a file that isn't
\* Maglev's was taken for the join, written over or deleted.
VARIABLES name, other, result, note, pick, parts, job, row, at, harm, stops
vars == <<name, other, result, note, pick, parts, job, row, at, harm, stops>>
Init == name = "free" /\ other = "free" /\ result = FALSE /\ note = FALSE /\ pick = "none" /\ parts = TRUE
        /\ job = "idle" /\ row = "waits" /\ at = "none" /\ harm = FALSE /\ stops = 0

Placed == (pick = "first" /\ name = "ours") \/ (pick = "next" /\ other = "ours")

\* Another app, or the person.
Appears == name = "free" /\ name' = "theirs" /\ UNCHANGED <<other, result, note, pick, parts, job, row, at, harm, stops>>
\* The finished video is moved off and another file gets its name.
Swapped == row = "done" /\ name = "ours" /\ name' = "theirs" /\ UNCHANGED <<other, result, note, pick, parts, job, row, at, harm, stops>>
Ended == stops < 2 /\ stops' = stops + 1 /\ job' = "idle" /\ UNCHANGED <<name, other, result, note, pick, parts, row, at, harm>>

\* What a try finds decides what it does: a file that is known to be the join is told to the engine as it is.
Known == IF Design = "trusts" THEN name # "free" ELSE (result /\ note) \/ (Placed /\ ~parts)
Look == job = "idle" /\ row = "waits" /\ (Known \/ parts) /\ job' = (IF Known THEN "told" ELSE "joins")
        /\ note' = (IF Known THEN note ELSE Design # "unnoted")
        /\ UNCHANGED <<name, other, result, pick, parts, row, at, harm, stops>>
Put == job = "joins" /\ Design \notin {"trusts", "replaces"} /\ result' = TRUE /\ job' = "told" /\ parts' \in {parts, FALSE}
       /\ UNCHANGED <<name, other, note, pick, row, at, harm, stops>>
\* The older designs give the join its own name at once.
PutOver == job = "joins" /\ Design \in {"trusts", "replaces"} /\ (Design = "replaces" \/ name = "free")
           /\ harm' = (harm \/ name = "theirs") /\ name' = "ours" /\ job' = "told"
           /\ UNCHANGED <<other, result, note, pick, parts, row, at, stops>>
Takes == job = "told" /\ Design \in {"trusts", "replaces"} /\ harm' = (harm \/ name = "theirs") /\ pick' = "first"
         /\ parts' = FALSE /\ job' = "named" /\ UNCHANGED <<name, other, result, note, row, at, stops>>

New == Design \notin {"trusts", "replaces"}
Pick == job = "told" /\ New /\ ~Placed /\ pick' = (IF name = "free" THEN "first" ELSE "next") /\ job' = "picked"
        /\ UNCHANGED <<name, other, result, note, parts, row, at, harm, stops>>
\* The rename never replaces a file. A name that was taken meanwhile leads to another choice.
Refused == job = "picked" /\ pick = "first" /\ name = "theirs" /\ job' = "told"
           /\ UNCHANGED <<name, other, result, note, pick, parts, row, at, harm, stops>>
Rename == job = "picked" /\ (pick = "next" \/ name = "free") /\ result' = FALSE /\ job' = "named"
          /\ name' = (IF pick = "first" THEN "ours" ELSE name) /\ other' = (IF pick = "next" THEN "ours" ELSE other)
          /\ parts' = FALSE /\ note' = FALSE /\ UNCHANGED <<pick, row, at, harm, stops>>
\* "late" saves the chosen name only with the finished row, so an end before that forgets it.
Forgets == Design = "late" /\ job = "idle" /\ row = "waits" /\ pick # "none" /\ pick' = "none"
           /\ UNCHANGED <<name, other, result, note, parts, job, row, at, harm, stops>>
\* The file was in place before Maglev ended.
Finds == job = "told" /\ New /\ Placed /\ job' = "named" /\ result' = FALSE /\ note' = FALSE /\ parts' = FALSE
         /\ UNCHANGED <<name, other, pick, row, at, harm, stops>>
Save == job = "named" /\ row' = "done" /\ at' = pick /\ job' = "idle" /\ UNCHANGED <<name, other, result, note, pick, parts, harm, stops>>

\* Remove with the file deletes the one the row made, known by its size and its last bytes.
Remove == row = "done" /\ row' = "gone"
          /\ harm' = (harm \/ (at = "first" /\ name = "theirs" /\ Design = "byname"))
          /\ name' = (IF at = "first" /\ (name = "ours" \/ Design = "byname") THEN "free" ELSE name)
          /\ other' = (IF at = "next" THEN "free" ELSE other)
          /\ UNCHANGED <<result, note, pick, parts, job, at, stops>>

Work == Look \/ Put \/ PutOver \/ Takes \/ Pick \/ Refused \/ Rename \/ Finds \/ Save
Next == Appears \/ Swapped \/ Ended \/ Forgets \/ Remove \/ Work \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Work)

\* A file that isn't Maglev's is never taken for the join, written over or deleted.
TheirsStays == ~harm
\* Once the parts are gone, the only bytes are in a file that Maglev knows.
StillKnown == (row = "waits" /\ ~parts /\ job = "idle") => Known
\* The video is in the folder once.
OnlyOne == ~(name = "ours" /\ other = "ours")
Ends == <>(row # "waits")
====
