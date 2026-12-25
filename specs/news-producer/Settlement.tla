---- MODULE Settlement ----
CONSTANT Design
VARIABLES row, disk, receipt, dirty
vars == <<row, disk, receipt, dirty>>
Init == /\ row \in {"baseline", "waiting"} /\ disk = row
        /\ receipt = "none" /\ dirty = FALSE
Seen == row \in {"baseline", "seen"}
Settled == /\ (~dirty \/ Design = "early")
           /\ (Seen \/ (Design = "detached" /\ receipt # "none"))
           /\ ~(Design = "legacy" /\ row = "baseline")
           /\ ~(Design = "lost" /\ row = "seen")
Deliver ==
    /\ row \in {"waiting", "removed", "replacement"} /\ receipt = "none"
    /\ row' = IF row = "waiting" THEN "seen" ELSE row
    /\ receipt' = "pending" /\ dirty' = TRUE /\ UNCHANGED disk
Flush ==
    /\ dirty /\ disk' = row /\ dirty' = FALSE /\ UNCHANGED <<row, receipt>>
Remove ==
    /\ row \in {"waiting", "seen"} /\ row' = "removed"
    /\ dirty' = TRUE /\ UNCHANGED <<disk, receipt>>
Reuse ==
    /\ row = "removed" /\ row' = "replacement"
    /\ dirty' = TRUE /\ UNCHANGED <<disk, receipt>>
Ack ==
    /\ ~dirty /\ receipt = "pending" /\ receipt' = "acked"
    /\ dirty' = TRUE /\ UNCHANGED <<row, disk>>
\* Failed persistence and replay of an already consumed key stutter.
Next == Deliver \/ Flush \/ Remove \/ Reuse \/ Ack \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Flush)
Safe == Settled => ~dirty /\ row = disk /\ Seen
Explicit == (~dirty /\ Seen) => Settled
Retry == (dirty /\ Seen) ~> (Settled \/ row \in {"removed", "replacement"})
====
