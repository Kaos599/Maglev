--------------------------- MODULE BusyRead ---------------------------
CONSTANT Design
VARIABLES initial, receipt, current, guard, result
vars == <<initial, receipt, current, guard, result>>

Init ==
    /\ initial \in {"busy", "idle", "incomplete"}
    /\ receipt \in {"live", "replay", "nativeBusy"}
    /\ current \in {"busy", "idle", "unknown"}
    /\ guard \in {"clear", "redraw", "localBusy", "interrupted"}
    /\ result = "pending"

Consume ==
    /\ result = "pending"
    /\ LET candidate == receipt = "live" /\ guard # "localBusy"
           refresh == candidate /\ initial = "busy" /\ Design # "stale"
           idle == initial = "idle" \/ (refresh /\ (current = "idle" \/ Design = "trust"))
           intact == guard = "clear" \/ (guard = "redraw" /\ Design # "invalidate")
       IN result' = IF candidate /\ idle /\ intact THEN "eligible" ELSE "silent"
    /\ UNCHANGED <<initial, receipt, current, guard>>

Next == Consume \/ (result # "pending" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Consume)
Safe == result = "eligible" =>
    /\ receipt = "live" /\ guard \in {"clear", "redraw"}
    /\ initial = "idle" \/ (initial = "busy" /\ current = "idle")
Fresh == (initial = "busy" /\ receipt = "live" /\ current = "idle" /\ guard \in {"clear", "redraw"})
         => result # "silent"
Consumed == <>(result # "pending")
=======================================================================
