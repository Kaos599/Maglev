--------------------------- MODULE KeyAttempt ---------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES pending, latest, owner, sheet, stored, disconnect, stale
vars == <<pending, latest, owner, sheet, stored, disconnect, stale>>
Keys == {"A","B"}
Init == /\ pending = {} /\ latest = "none" /\ owner = "none" /\ sheet = "none"
        /\ stored = "old" /\ disconnect = FALSE /\ stale = FALSE
\* Bridge entry orders submissions. Worker and UI delivery can each run in either order.
Submit(k) ==
  /\ IF k = "A" THEN latest = "none" ELSE latest \in {"A","closedA","forgetA"}
  /\ latest' = k /\ sheet' = k /\ owner' = k
  /\ pending' = pending \cup {<<k,"work">>}
  /\ UNCHANGED <<stored,disconnect,stale>>
Dismiss ==
  /\ latest \in Keys /\ latest' \in (IF latest = "A" THEN {"closedA","forgetA"} ELSE {"closedB","forgetB"})
  /\ sheet' = "none" /\ owner' = "none" /\ disconnect' = (disconnect \/ latest' \in {"forgetA","forgetB"})
  /\ UNCHANGED <<pending,stored,stale>>
Forget ==
  /\ disconnect /\ disconnect' = FALSE /\ stored' = IF latest = "B" /\ stored = "B" THEN stored ELSE "none"
  /\ UNCHANGED <<pending,latest,owner,sheet,stale>>
Worker(k) ==
  /\ <<k,"work">> \in pending
  /\ owner' = IF Design = "dispatch" THEN k ELSE owner
  /\ pending' = (pending \ {<<k,"work">>}) \cup {<<k,"reply">>}
  /\ UNCHANGED <<latest,stored,disconnect,sheet,stale>>
Reply(k) ==
  /\ <<k,"reply">> \in pending
  /\ \E valid \in BOOLEAN :
       LET accept == k = owner \/ Design = "blind"
       IN /\ disconnect' = (disconnect /\ ~(valid /\ accept))
          /\ stored' = IF valid /\ accept THEN k ELSE stored
          /\ pending' = (pending \ {<<k,"reply">>}) \cup {<<k,IF accept THEN "ui" ELSE "cancel">>}
          /\ stale' = (stale \/ ((accept \/ (valid /\ Design = "earlyPlan")) /\ k # latest))
  /\ UNCHANGED <<latest,owner,sheet>>
Render(k) ==
  /\ \E r \in {"ui","cancel"} :
       /\ <<k,r>> \in pending /\ pending' = pending \ {<<k,r>>}
       /\ stale' = (stale \/ (r = "ui" /\ (k = sheet \/ Design = "unguarded") /\ k # latest))
  /\ UNCHANGED <<latest,owner,sheet,stored,disconnect>>
Next == Dismiss \/ Forget \/ (\E k \in Keys : Submit(k) \/ Worker(k) \/ Reply(k) \/ Render(k))
Spec == Init /\ [][Next \/ UNCHANGED vars]_vars /\ WF_vars(Next)
Current == ~stale /\ (latest \in {"forgetA","forgetB"} /\ ~disconnect => stored = "none")
Settled == <>[](pending = {} /\ ~disconnect)
=============================================================================
