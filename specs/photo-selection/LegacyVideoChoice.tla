---- MODULE LegacyVideoChoice ----
CONSTANT Design
VARIABLES phase, answer, choice, sent, alreadyAdded, freshOutcome
vars == <<phase, answer, choice, sent, alreadyAdded, freshOutcome>>

Init ==
    /\ phase \in {"expired", "failed", "fresh"}
    /\ answer \in CASE phase = "expired" -> {"clip", "ambiguous"}
                    [] phase = "fresh" -> {"clip"}
                    [] OTHER -> {"missing"}
    /\ choice = "missing" /\ sent = FALSE
    /\ alreadyAdded \in BOOLEAN /\ freshOutcome = "none"

Prepare ==
    /\ phase \in {"expired", "failed"} /\ phase' = "waiting"
    /\ choice' = IF Design = "discard" THEN "missing"
                 ELSE IF answer = "clip" THEN "clip" ELSE "unproven"
    /\ answer' = "missing" /\ UNCHANGED <<sent, alreadyAdded, freshOutcome>>

ReadWithoutRoster ==
    /\ phase = "waiting" /\ phase' = "finished"
    /\ sent' = (choice = "missing")
    /\ UNCHANGED <<answer, choice, alreadyAdded, freshOutcome>>

PrepareFresh ==
    /\ phase = "fresh" /\ phase' = "prepared-fresh"
    /\ choice' = IF Design = "skip-fresh" THEN choice ELSE answer
    /\ UNCHANGED <<answer, sent, alreadyAdded, freshOutcome>>

UseFresh ==
    /\ phase = "prepared-fresh" /\ phase' = "finished-fresh"
    /\ freshOutcome' = IF choice # "clip" THEN "refused"
                        ELSE IF alreadyAdded THEN "matched" ELSE "added"
    /\ UNCHANGED <<answer, choice, sent, alreadyAdded>>

Spec == Init /\ [][Prepare \/ ReadWithoutRoster \/ PrepareFresh \/ UseFresh]_vars
NoSubstitute == ~sent
FreshClipHandled == phase = "finished-fresh" =>
    freshOutcome = (IF alreadyAdded THEN "matched" ELSE "added")
====
