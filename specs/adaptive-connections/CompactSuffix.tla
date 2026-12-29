------------------------- MODULE CompactSuffix -------------------------
EXTENDS Naturals, Sequences
\* At the first compact completion after slow headers and an opening refusal.
\* All requests in the first four ranges retain their byte offsets and indices.
VARIABLES n, slots, total, guard, layout, queue, done
vars == <<n, slots, total, guard, layout, queue, done>>
Min(a,b) == IF a < b THEN a ELSE b
\* End-exclusive offsets give the first remainder ranges one extra byte.
Split(start, size, count) ==
  [i \in 1..count |-> start + i * (size \div count) + Min(i, size % count)]
Original == Split(0, total, n)
Prefix == SubSeq(Original, 1, 4)
Indices(k) == [i \in 1..(k-4) |-> i + 4]
\* A representative refused prefix is queued after the untouched suffix.
Refused == [i \in 1..(4-slots) |-> i]
Init ==
  /\ n \in 5..32
  /\ slots \in 1..3
  /\ total \in {n * 7, n * 7 + 3, n * 8 - 1}
  /\ guard \in {"clean", "claimed", "written", "active", "tail", "retried", "missing"}
  /\ layout = Original
  /\ queue = (IF guard = "missing" THEN Tail(Indices(n)) ELSE Indices(n)) \o Refused
  /\ done = FALSE

FirstFinish ==
  /\ ~done
  /\ done' = TRUE
  /\ IF n > 4 + 2 * slots /\ SubSeq(queue, 1, n - 4) = Indices(n)
        /\ guard \notin {"claimed", "written", "active", "tail", "retried"}
     THEN /\ layout' = Prefix \o Split(layout[4], total - layout[4], 2 * slots)
          /\ queue' = SubSeq(queue, n - 3, Len(queue)) \o Indices(4 + 2 * slots)
     ELSE UNCHANGED <<layout, queue>>
  /\ UNCHANGED <<n, slots, total, guard>>
Spec == Init /\ [][FirstFinish]_vars
PrefixStable == SubSeq(layout, 1, 4) = Prefix
WholeFile == /\ layout[Len(layout)] = total
             /\ \A i \in 2..Len(layout) : layout[i] > layout[i-1]
SafeQueue == IF done /\ guard = "clean" /\ n > 4 + 2 * slots
             THEN Len(layout) = 4 + 2 * slots /\ queue = Refused \o Indices(Len(layout))
             ELSE layout = Original /\ queue = (IF guard = "missing" THEN Tail(Indices(n)) ELSE Indices(n)) \o Refused
========================================================================
