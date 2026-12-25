---- MODULE ResetMarks ----
CONSTANT Design
VARIABLES stage, marked, rotated, saved
vars == <<stage,marked,rotated,saved>>
Services == {"target","other"}
Init == /\ stage = "before" /\ marked = {} /\ rotated = FALSE /\ saved = FALSE
Mark(ok) ==
  /\ stage = "before"
  /\ marked' = IF ok THEN (IF Design = "omit" THEN {"other"} ELSE Services) ELSE {}
  /\ stage' = IF ok \/ Design = "ignore" THEN "allowed" ELSE "stop"
  /\ rotated' = (Design = "first")
  /\ UNCHANGED saved
Rotate ==
  /\ stage = "allowed" /\ stage' = "replacement" /\ rotated' = TRUE
  /\ UNCHANGED <<marked,saved>>
Replace(ok) ==
  /\ stage = "replacement" /\ stage' = "stop"
  /\ saved' = ok
  /\ marked' = IF ok THEN marked \ {"target"} ELSE marked
  /\ UNCHANGED rotated
Next == Mark(TRUE) \/ Mark(FALSE) \/ Rotate \/ Replace(TRUE) \/ Replace(FALSE)
Spec == Init /\ [][Next \/ UNCHANGED vars]_vars /\ WF_vars(Next)
Covered == rotated => marked = (IF saved THEN {"other"} ELSE Services)
Settled == <>(stage = "stop")
====
