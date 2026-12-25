---------------- MODULE Offline ----------------
CONSTANT Design
VARIABLES phase, match, changed, connects
vars == <<phase, match, changed, connects>>
\* A direct link under a network hold. The local lookup can also fail.
Init == /\ phase \in {"automatic","blocked"} /\ match \in {"free","owned","unknown"}
        /\ changed = FALSE /\ connects = FALSE
\* Add without asking has already discovered the hold. Reuse that result locally.
Fallback == /\ phase = "automatic"
            /\ phase' = IF Design = "skipCard" THEN "review" ELSE "blocked"
            /\ UNCHANGED <<match, changed, connects>>
Inspect == /\ phase = "blocked"
           /\ phase' = IF match # "free" \/ Design = "requireServer" THEN "review" ELSE "offer"
           /\ UNCHANGED <<match, changed, connects>>
\* A new owner, a changed folder, or an unavailable second lookup.
Tap == /\ phase = "offer" /\ changed' \in BOOLEAN
       /\ phase' = IF changed' /\ Design # "skipCheck" THEN "review" ELSE "paused"
       /\ connects' = (Design = "probeAgain")
       /\ UNCHANGED match
Next == Fallback \/ Inspect \/ Tap \/ (phase \in {"review","paused"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Fallback) /\ WF_vars(Inspect) /\ WF_vars(Tap)
Available == phase = "review" => match # "free" \/ changed
Guarded == phase = "paused" => match = "free" /\ ~changed
Quiet == ~connects
Settles == <>(phase \in {"review","paused"})
====
