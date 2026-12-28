--------------------- MODULE CompletedAccountHandoff ---------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES consent, used, sameLink, private, phase, ticket, expired, stopped, delivered, reads, history
vars == <<consent, used, sameLink, private, phase, ticket, expired, stopped, delivered, reads, history>>
Init == /\ consent \in BOOLEAN /\ used \in BOOLEAN /\ sameLink \in BOOLEAN /\ private \in BOOLEAN
        /\ phase = "card" /\ ticket = FALSE /\ expired = FALSE /\ stopped = FALSE
        /\ delivered = FALSE /\ reads = 0 /\ history = FALSE
Open == /\ phase = "card" /\ phase' = "options"
        /\ ticket' = (private /\ consent /\ used)
        /\ UNCHANGED <<consent, used, sameLink, private, expired, stopped, delivered, reads, history>>
Expire == /\ phase = "options" /\ ~expired /\ expired' = TRUE
          /\ UNCHANGED <<consent, used, sameLink, private, phase, ticket, stopped, delivered, reads, history>>
Take == /\ phase = "options" /\ phase' = "read"
        /\ ticket' = (ticket /\ Design = "replay")
        /\ LET eligible == ticket /\ ~stopped /\ (sameLink \/ Design = "wrongLink") /\ (~expired \/ Design = "expired")
           IN /\ delivered' = (eligible /\ Design # "drop")
              /\ reads' = reads + IF eligible /\ Design # "drop" THEN 1 ELSE 0
        /\ UNCHANGED <<consent, used, sameLink, private, expired, stopped, history>>
Cancel == /\ phase \in {"options", "read"} /\ ~stopped /\ stopped' = TRUE
          /\ ticket' = FALSE
          /\ UNCHANGED <<consent, used, sameLink, private, phase, expired, delivered, reads, history>>
Finish == /\ phase = "read" /\ phase' = "done"
          /\ delivered' = (delivered /\ (~stopped \/ Design = "late"))
          /\ history' = (private /\ Design = "persist")
          /\ UNCHANGED <<consent, used, sameLink, private, ticket, expired, stopped, reads>>
Replay == /\ phase = "done" /\ ticket /\ reads <= 1 /\ reads' = reads + 1
          /\ UNCHANGED <<consent, used, sameLink, private, phase, ticket, expired, stopped, delivered, history>>
Next == Open \/ Expire \/ Take \/ Cancel \/ Finish \/ Replay \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
Allowed == private /\ consent /\ used /\ sameLink /\ ~expired
NoUnapproved == delivered => Allowed
Preserves == phase \in {"read", "done"} /\ Allowed /\ ~stopped => delivered
NoHistory == ~history
OneUse == reads <= 1
NoLateConsent == (phase = "done" /\ stopped) => ~delivered
=============================================================================
