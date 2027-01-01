----------------------------- MODULE StreamFeed -----------------------------
EXTENDS Naturals, Sequences
CONSTANT Design
VARIABLES asked, read, shown, waiting
vars == <<asked, read, shown, waiting>>
\* A feed of three videos on one server with room for three. Each video has a main
\* playlist and one that the main one names, asked for in any order. Nobody knows
\* which is which until the main one has been read, and that can take a while.
Videos == 1..3
Kinds == {"main", "part"}
Places == 3
In(s, r) == \E i \in 1..Len(s) : s[i] = r
Without(s, r) == SelectSeq(s, LAMBDA x : x # r)
\* shown holds the rows that take a place, waiting the ones that made room, oldest first.
Init == asked = {} /\ read = {} /\ shown = <<>> /\ waiting = <<>>

\* ManifestAdmissions.admit. The part of a playlist that was read takes no place.
Ask(v, k) ==
  /\ <<v, k>> \notin asked /\ asked' = asked \cup {<<v, k>>}
  /\ UNCHANGED read
  /\ IF k = "part" /\ v \in read /\ Design # "files"
     THEN UNCHANGED <<shown, waiting>>
     ELSE IF Len(shown) = Places
       THEN /\ shown' = Append(Tail(shown), <<v, k>>)
            /\ waiting' = Append(waiting, Head(shown))
       ELSE /\ shown' = Append(shown, <<v, k>>)
            /\ UNCHANGED waiting

\* ManifestAdmissions.names. The part gives its place back, and one that waits takes it:
\* the main playlist itself, else the newest.
Read(v) ==
  /\ <<v, "main">> \in asked /\ v \notin read /\ read' = read \cup {v}
  /\ UNCHANGED asked
  /\ IF Design = "files" \/ (Design = "ignore" /\ In(waiting, <<v, "main">>))
     THEN UNCHANGED <<shown, waiting>>
     ELSE LET s == Without(shown, <<v, "part">>)
              w == Without(waiting, <<v, "part">>)
              back == IF In(w, <<v, "main">>) THEN <<v, "main">> ELSE w[Len(w)]
          IN IF Len(s) < Places /\ Len(w) > 0 /\ Design # "forget"
             THEN shown' = Append(s, back) /\ waiting' = Without(w, back)
             ELSE shown' = s /\ waiting' = w

Done == asked = Videos \X Kinds /\ read = Videos
Step == \E v \in Videos : Read(v) \/ \E k \in Kinds : Ask(v, k)
Next == Step \/ (Done /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Step)

Bounded == Len(shown) <= Places
\* Each video has its own row, and nothing else has one.
Complete == Done => \A v \in Videos : In(shown, <<v, "main">>)
Settles == <>Done
=============================================================================
