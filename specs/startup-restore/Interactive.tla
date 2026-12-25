--------------------------- MODULE Interactive ---------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES entry, owner, file, phase, freshEffects, change, attempt
vars == <<entry, owner, file, phase, freshEffects, change, attempt>>
Init == /\ change = "same" /\ attempt = "none"
        /\ entry \in {"Add", "Share"} /\ owner \in {"live", "deferred", "new"}
        /\ file \in BOOLEAN /\ phase = "resolve" /\ freshEffects = FALSE
Eligible == file /\ owner = "deferred"
\* Assume an active saved row with room to start. Quick Share renders before
\* its worker finishes. An ordinary add can also arrive outside the card.
EarlyQueue == /\ entry = "Share" /\ file /\ phase = "resolve" /\ attempt = "none"
              /\ attempt' = IF Design = "early" THEN "sent" ELSE "blocked"
              /\ UNCHANGED <<entry, owner, file, phase, freshEffects, change>>
Ordinary == /\ Eligible /\ change = "same" /\ phase \in {"resolve", "repair"} /\ attempt = "none"
            /\ attempt' = IF Design = "implicit" THEN "started" ELSE "duplicate"
            /\ UNCHANGED <<entry, owner, file, phase, freshEffects, change>>
Inspect == /\ phase = "resolve"
           /\ phase' = IF owner = "new" THEN "add"
                       ELSE IF (Eligible /\ Design # entry) \/ (file /\ Design = "all")
                            THEN "repair" ELSE "duplicate"
           /\ UNCHANGED <<entry, owner, file, freshEffects, change, attempt>>
Drift == /\ phase = "repair" /\ change = "same"
         /\ change' \in {"removed", "live", "otherFile"}
         /\ UNCHANGED <<entry, owner, file, phase, freshEffects, attempt>>
Stale == change # "same"
Commit == /\ phase \in {"add", "repair"}
          /\ phase' = IF Stale THEN (IF Design = "unbound" THEN "added" ELSE "refused")
                      ELSE IF owner = "new" THEN "added"
                      ELSE IF Eligible THEN "repaired" ELSE "duplicate"
          /\ freshEffects' = ((Stale /\ Design = "unbound") \/ owner = "new" \/ (Eligible /\ Design = "fresh"))
          /\ UNCHANGED <<entry, owner, file, change, attempt>>
Next == EarlyQueue \/ Ordinary \/ Inspect \/ Drift \/ Commit \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Inspect) /\ WF_vars(Commit)
Safe == /\ attempt \in {"none", "blocked", "duplicate"}
        /\ (Stale => phase \in {"repair", "refused"})
        /\ (phase = "repair" => Eligible)
        /\ (phase = "duplicate" => ~Eligible)
        /\ (freshEffects = (phase = "added"))
        /\ (phase = "repaired" => Eligible)
Reachable == Eligible ~> (phase = "repaired" \/ (phase = "refused" /\ Stale))
==========================================================================
