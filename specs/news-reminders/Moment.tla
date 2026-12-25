---- MODULE Moment ----
CONSTANT Design
VARIABLES origin, phase, used, busy, sample, missed, tip, restarted
vars == <<origin, phase, used, busy, sample, missed, tip, restarted>>
fixed == <<origin, used, busy, restarted>>
Init ==
    /\ origin \in {"quick", "job", "other"} /\ phase = "submit"
    /\ used = FALSE /\ busy = FALSE /\ sample = "unknown" /\ missed = FALSE /\ tip = "none" /\ restarted = FALSE
Submit ==
    /\ phase = "submit" /\ phase' = "live"
    /\ used' = (origin # "other" /\ Design # origin)
    /\ UNCHANGED <<origin, busy, sample, missed, tip, restarted>>
Probe ==
    /\ phase = "live" /\ phase' = "sampled"
    /\ sample' = IF busy THEN "busy" ELSE "idle"
    /\ UNCHANGED <<fixed, missed, tip>>
Exception ==
    /\ phase \in {"live", "sampled"} /\ missed' = TRUE
    /\ phase' = IF Design = "throw" THEN "live" ELSE "consumed"
    /\ UNCHANGED <<fixed, sample, tip>>
Start ==
    /\ phase \in {"live", "sampled", "reserved"} /\ busy = FALSE /\ busy' = TRUE
    /\ UNCHANGED <<origin, phase, used, sample, missed, tip, restarted>>
Commit ==
    /\ phase = "sampled"
    /\ LET reserve == sample = "idle" /\ (missed = FALSE \/ Design = "throw")
       IN /\ phase' = IF reserve THEN "reserved" ELSE "consumed"
          /\ tip' = IF reserve THEN (IF used THEN "watches" ELSE "video") ELSE "none"
    /\ UNCHANGED <<fixed, sample, missed>>
StoreFailure ==
    /\ phase = "sampled" /\ missed' = TRUE /\ phase' = "live"
    /\ UNCHANGED <<fixed, sample, tip>>
HandOff ==
    /\ phase = "reserved"
    /\ phase' = IF busy /\ Design # "cached" THEN "consumed" ELSE "posted"
    /\ UNCHANGED <<fixed, sample, missed, tip>>
Restart ==
    /\ phase \in {"live", "sampled", "reserved"} /\ restarted = FALSE /\ restarted' = TRUE
    /\ missed' = TRUE /\ phase' = IF phase = "reserved" THEN "consumed" ELSE "live"
    /\ UNCHANGED <<origin, used, busy, sample, tip>>
Done == phase \in {"consumed", "posted"}
Next == Submit \/ Probe \/ Exception \/ Start \/ Commit \/ StoreFailure
        \/ HandOff \/ Restart \/ (Done /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Submit) /\ WF_vars(Probe)
        /\ SF_vars(Commit) /\ WF_vars(HandOff)
NoCatchUp == phase = "posted" => missed = FALSE
IdleAtPost == phase = "posted" => busy = FALSE
RightTip == phase = "posted" => tip = IF origin = "other" THEN "video" ELSE "watches"
HealthyPosts == Done /\ busy = FALSE /\ missed = FALSE => phase = "posted"
EventuallySettled == <>Done
====
