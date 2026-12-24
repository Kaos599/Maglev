------------------------- MODULE PhotoReshare -------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES prior, remaining, adding, written, skipped, restarted, stopped
vars == <<prior, remaining, adding, written, skipped, restarted, stopped>>
Picks == {1,2}
Init == /\ prior \in [Picks -> {"same","moved","otherPost","changed","video","unmarked","failed","gone"}]
        /\ remaining = Picks /\ adding = 0 /\ written = {} /\ skipped = {}
        /\ restarted = FALSE /\ stopped = FALSE
Existing == {i \in Picks : prior[i] \in {"same","moved"}}
Match(i) == CASE Design = "blind" -> FALSE
              [] Design = "slot" -> prior[i] \in {"same","moved","changed","unmarked"}
              [] OTHER -> i \in Existing
Claim(i) == /\ ~stopped /\ adding = 0 /\ i \in remaining
            /\ LET duplicate == Match(i) /\ i \notin written
               IN /\ skipped' = IF duplicate THEN skipped \cup {i} ELSE skipped
                  /\ adding' = IF duplicate \/ i \in written THEN 0 ELSE i
            /\ remaining' = remaining \ {i}
            /\ UNCHANGED <<prior,written,restarted,stopped>>
Write == /\ ~stopped /\ adding # 0 /\ adding \notin written
         /\ written' = written \cup {adding}
         /\ UNCHANGED <<prior,remaining,adding,skipped,restarted,stopped>>
Settle == /\ ~stopped /\ adding \in written /\ adding' = 0
          /\ UNCHANGED <<prior,remaining,written,skipped,restarted,stopped>>
Restart == /\ ~stopped /\ ~restarted /\ adding # 0
           /\ restarted' = TRUE /\ remaining' = remaining \cup {adding} /\ adding' = 0
           /\ UNCHANGED <<prior,written,skipped,stopped>>
Stop == /\ ~stopped /\ stopped' = TRUE
        /\ UNCHANGED <<prior,remaining,adding,written,skipped,restarted>>
Complete == remaining = {} /\ adding = 0
Next == (\E i \in Picks : Claim(i)) \/ Write \/ Settle \/ Restart \/ Stop
        \/ ((stopped \/ Complete) /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
NoCopy == adding \notin Existing /\ written \cap Existing = {}
NoFalseSkip == skipped \subseteq Existing
Exact == Complete => (skipped = Existing /\ written = Picks \ Existing)
Settles == <>(stopped \/ Complete)
=======================================================================
