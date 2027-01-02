--------------------------- MODULE StreamCapacity ---------------------------
EXTENDS Naturals, Sequences
CONSTANT Design
VARIABLES shown, dropped, returned, plays, last, moves
vars == <<shown, dropped, returned, plays, last, moves>>
\* Four videos of one server and two places. shown holds the rows, oldest first.
\* Qualities that a listed main playlist names take no place and are left out.
Videos == 1..4
Places == 2
Listed(v) == \E i \in 1..Len(shown) : shown[i] = v
Init == /\ shown = <<>> /\ dropped = {} /\ returned = {}
        /\ plays = 0 /\ last = 0 /\ moves = 0

Free == {i \in 1..Len(shown) : shown[i] # plays \/ Design = "evictPlaying"}
Full == Len(shown) = Places
Refused(v) == \/ v \in dropped /\ v \in returned /\ Design # "thrash"
              \/ Full /\ (Free = {} \/ Design = "reject")
Out == IF Full THEN {shown[CHOOSE i \in Free : \A j \in Free : i <= j]} ELSE {}

\* ManifestAdmissions.admit, called with the tracker locked.
Ask(v) ==
  /\ last' = v
  /\ UNCHANGED plays
  /\ IF Listed(v) \/ Refused(v)
     THEN UNCHANGED <<shown, dropped, returned, moves>>
     ELSE /\ shown' = Append(SelectSeq(shown, LAMBDA x : x \notin Out), v)
          /\ dropped' = (dropped \cup Out) \ {v}
          /\ returned' = IF v \in dropped THEN returned \cup {v} ELSE returned
          /\ moves' = IF Full /\ moves < 9 THEN moves + 1 ELSE moves
Play(v) == Listed(v) /\ plays' = v /\ UNCHANGED <<shown, dropped, returned, last, moves>>
Stop == plays' = 0 /\ UNCHANGED <<shown, dropped, returned, last, moves>>
Next == Stop \/ \E v \in Videos : Ask(v) \/ Play(v)
Spec == Init /\ [][Next]_vars

Bounded == Len(shown) <= Places
\* The video asked for last is listed, unless it has had its second turn already.
NewKept == last # 0 /\ last \notin returned => Listed(last)
PlayingKept == plays # 0 => Listed(plays)
\* Each video makes room twice at most, so the rows come to rest.
Settles == moves <= 8
=============================================================================
