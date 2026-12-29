------------------------- MODULE CompactSuffix -------------------------
EXTENDS Naturals, Sequences
\* First completion after a slow opening or a rejected capacity probe.
VARIABLES n, slots, total, guard, layout, queue, done, prefix
vars == <<n, slots, total, guard, layout, queue, done, prefix>>
Min(a,b) == IF a < b THEN a ELSE b
Split(start, size, count) ==
  [i \in 1..count |-> start + i * (size \div count) + Min(i, size % count)]
Original == Split(0, total, n)
Opening == prefix = 4
Count == IF Opening THEN 2 * slots ELSE slots
Refused == [i \in 1..(4-slots) |-> i] \o (IF Opening THEN <<>> ELSE <<prefix>>)
Skip == IF Opening THEN 0 ELSE (slots - (Len(Refused) % slots)) % slots
First == prefix + Skip
Enough == IF Opening THEN n > First + Count ELSE n >= First + 2 * slots
Indices(lo,hi) == [i \in 1..(hi-lo) |-> lo + i]
InitialQueue == (IF guard = "missing" THEN Tail(Indices(prefix,n)) ELSE Indices(prefix,n)) \o Refused
Init ==
  /\ n \in 5..32
  /\ prefix \in 4..(n-1)
  /\ slots \in 1..3
  /\ total \in {n * 7, n * 7 + 3, n * 8 - 1}
  /\ guard \in {"clean", "claimed", "written", "active", "tail", "retried", "missing"}
  /\ layout = Original
  /\ queue = InitialQueue
  /\ done = FALSE

Batch ==
  /\ ~done
  /\ done' = TRUE
  /\ IF Enough /\ SubSeq(queue, Skip + 1, n - prefix) = Indices(First,n)
        /\ guard \notin {"claimed", "written", "active", "tail", "retried"}
     THEN /\ layout' = SubSeq(layout,1,First) \o Split(layout[First], total - layout[First], Count)
          /\ queue' = SubSeq(queue,1,Skip) \o SubSeq(queue,n - prefix + 1,Len(queue)) \o Indices(First,First+Count)
     ELSE UNCHANGED <<layout, queue>>
  /\ UNCHANGED <<n, slots, total, guard, prefix>>
Spec == Init /\ [][Batch]_vars
PrefixStable == SubSeq(layout, 1, Min(n,First)) = SubSeq(Original,1,Min(n,First))
WholeFile == /\ layout[Len(layout)] = total
             /\ \A i \in 2..Len(layout) : layout[i] > layout[i-1]
SafeQueue == IF done /\ guard = "clean" /\ Enough
             THEN /\ Len(layout) = First + Count
                  /\ queue = Indices(prefix,First) \o Refused \o Indices(First,Len(layout))
                  /\ Opening \/ (Len(queue) % slots) = 0
             ELSE layout = Original /\ queue = InitialQueue
========================================================================
