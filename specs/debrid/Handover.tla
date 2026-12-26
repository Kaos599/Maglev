--------------------------- MODULE Handover ---------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES saved, engine, startup, sheet, bad
vars == <<saved, engine, startup, sheet, bad>>
\* One outstanding read of A, one intervening account action, one submitted key.
Init == /\ saved = "A" /\ engine = "A" /\ startup = TRUE
        /\ sheet = "idle" /\ bad = FALSE
Restore ==
  /\ startup /\ startup' = FALSE
  /\ engine' = IF Design = "stale" \/ (saved = "A" /\ ~bad) THEN "A" ELSE engine
  /\ UNCHANGED <<saved, sheet, bad>>
Change ==
  /\ sheet = "idle" /\ saved = "A"
  /\ saved' \in {"B", "none"} /\ engine' = saved' /\ bad' = FALSE
  /\ UNCHANGED <<startup, sheet>>
Refuse ==
  /\ saved = "A" /\ sheet = "idle" /\ ~bad
  /\ engine' = "none" /\ bad' = TRUE
  /\ UNCHANGED <<startup, saved, sheet>>
Submit ==
  /\ bad /\ sheet = "idle" /\ sheet' = "checkingA"
  /\ UNCHANGED <<startup, saved, engine, bad>>
Edit ==
  /\ sheet = "checkingA" /\ Design = "edit" /\ sheet' = "showingB"
  /\ UNCHANGED <<startup, saved, engine, bad>>
Validated ==
  /\ sheet \in {"checkingA", "showingB"}
  /\ sheet' = "connected" /\ bad' = FALSE
  /\ engine' = IF Design = "blocked" THEN engine ELSE "A"
  /\ UNCHANGED <<startup, saved>>
Next == Restore \/ Change \/ Refuse \/ Submit \/ Edit \/ Validated \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Restore) /\ WF_vars(Validated)
Aligned == engine = (IF bad THEN "none" ELSE saved)
Stable == sheet # "showingB"
Settled == <>~startup /\ (sheet = "checkingA" ~> sheet = "connected")
=======================================================================
