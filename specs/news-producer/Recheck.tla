---- MODULE Recheck ----
CONSTANT Design
VARIABLES phase, result, kind, owner, checked, credit
vars == <<phase, result, kind, owner, checked, credit>>
Init ==
    /\ phase \in {"active", "checking", "waiting"}
    /\ result \in {"complete", "partial", "empty"}
    /\ kind \in {"stagedRecheck", "direct", "move", "fresh"}
    /\ owner = "original" /\ checked = FALSE /\ credit = FALSE
Replace ==
    /\ owner = "original" /\ ~checked
    /\ owner' = "replacement" /\ phase' = "active"
    /\ UNCHANGED <<checked, result, kind, credit>>
FinishPiece ==
    /\ owner = "original" /\ ~checked /\ phase # "waiting"
    /\ phase' = "waiting"
    /\ UNCHANGED <<owner, result, kind, checked, credit>>
Eligible == kind = "stagedRecheck" /\ result = "complete"
Check ==
    /\ ~checked /\ checked' = TRUE
    /\ LET settle == Eligible /\ Design # "ignore"
                    /\ (owner = "original" \/ Design = "reuse")
                    /\ (phase # "waiting" \/ Design = "overwrite")
       IN /\ phase' = IF settle THEN "settled" ELSE phase
          /\ credit' = (settle /\ Design = "earn")
    /\ UNCHANGED <<kind, result, owner>>
Next == Check \/ Replace \/ FinishPiece \/ (checked /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Check)
NoCredit == ~credit
Current == owner = "replacement" => phase = "active"
EligibleOnly == phase = "settled" => Eligible
Preserve == [][phase = "waiting" /\ owner' = owner => phase' = "waiting"]_vars
Released == checked /\ Eligible /\ owner = "original" => phase \in {"settled", "waiting"}
Terminates == <>checked
====
