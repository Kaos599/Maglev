---- MODULE SharedAdmission ----
EXTENDS Naturals, FiniteSets
CONSTANT Design
Requests == {"one", "two", "three"}
Sources == {"direct", "sniff"}
Limit == 2
VARIABLES page, seen, charges, listed, playback
vars == <<page, seen, charges, listed, playback>>
Init == /\ page = 1 /\ seen = {} /\ charges = 0 /\ listed = {} /\ playback = TRUE
Observe(r, source) ==
  /\ r \in Requests /\ source \in Sources
  /\ LET known == r \in seen
         bypass == Design = "bypass" /\ source = "direct" /\ ~known
         fits == known \/ charges < Limit
     IN /\ IF bypass
             THEN /\ listed' = listed \cup {[request |-> r, owner |-> page]}
                  /\ UNCHANGED <<seen, charges, playback>>
             ELSE IF fits
               THEN /\ seen' = seen \cup {r}
                    /\ charges' = charges + (IF ~known \/ Design = "twice" THEN 1 ELSE 0)
                    /\ listed' = listed \cup {[request |-> r, owner |-> page]}
                    /\ UNCHANGED playback
               ELSE /\ playback' = (Design # "block")
                    /\ UNCHANGED <<seen, charges, listed>>
  /\ UNCHANGED page
Navigate == /\ page = 1 /\ page' = 2 /\ seen' = {} /\ charges' = 0 /\ listed' = {} /\ UNCHANGED playback
Next == (\E r \in Requests, s \in Sources: Observe(r, s)) \/ Navigate
Spec == Init /\ [][Next]_vars
OneCharge == charges = Cardinality(seen)
Bounded == charges <= Limit
OnlyAdmitted == \A row \in listed: row.request \in seen /\ row.owner = page
PlaybackUnchanged == playback
====
