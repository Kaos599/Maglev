---------------------------- MODULE NoticeEdits ----------------------------
EXTENDS Naturals, Sequences
CONSTANT Design
VARIABLES queue, original, removed, posted, expected
vars == <<queue, original, removed, posted, expected>>
Init == /\ queue \in {<<{"a"}, {"b"}>>, <<{"a","b"}>>}
        /\ original = queue /\ removed = {} /\ posted = {} /\ expected = {}
Remove(k) ==
    /\ k \notin removed /\ removed' = removed \cup {k}
    /\ queue' = [i \in DOMAIN queue |->
          IF (Design = "latest" /\ i < Len(queue)) \/
             (Design = "visible" /\ queue[i] \ {k} # {})
          THEN queue[i] ELSE queue[i] \ {k}]
    /\ UNCHANGED <<original, posted, expected>>
Dispatch ==
    /\ queue # <<>> /\ posted' = Head(queue) /\ expected' = Head(original) \ removed
    /\ queue' = Tail(queue) /\ original' = Tail(original)
    /\ UNCHANGED removed
Next == Dispatch \/ (\E k \in {"a","b"} : Remove(k)) \/ (queue = <<>> /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
Accurate == /\ posted = expected
            /\ \A i \in DOMAIN queue : queue[i] = original[i] \ removed
=============================================================================
