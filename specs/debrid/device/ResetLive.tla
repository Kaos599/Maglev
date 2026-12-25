---- MODULE ResetLive ----
CONSTANT Design
VARIABLES stage, live, checked
vars == <<stage,live,checked>>
Services == {"target","other"}
Init == /\ stage = "before" /\ live = Services /\ checked = FALSE
Read ==
  /\ stage = "before" /\ ~checked
  /\ checked' = TRUE /\ UNCHANGED <<stage,live>>
Reset ==
  /\ stage = "before"
  /\ stage' = "suspended"
  /\ live' = IF Design = "diskOnly" THEN live ELSE {}
  /\ UNCHANGED checked
Finish(ok) ==
  /\ stage = "suspended"
  /\ stage' = IF ok THEN "saved" ELSE "failed"
  /\ live' = IF ok THEN live \cup {"target"} ELSE live
  /\ UNCHANGED checked
Restore ==
  /\ checked /\ stage \in {"saved","failed"}
  /\ live' = IF Design = "stale" THEN live \cup {"other"} ELSE live
  /\ checked' = FALSE /\ UNCHANGED stage
Next == Read \/ Reset \/ Finish(TRUE) \/ Finish(FALSE) \/ Restore
Spec == Init /\ [][Next \/ UNCHANGED vars]_vars /\ WF_vars(Next)
Suspended == stage = "before" \/ live = (IF stage = "saved" THEN {"target"} ELSE {})
Settled == <>(stage \in {"saved","failed"} /\ ~checked)
====
