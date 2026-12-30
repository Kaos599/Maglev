----------------------------- MODULE BrowserMenu -----------------------------
EXTENDS Naturals
VARIABLE page, last
vars == <<page, last>>
Init == /\ page = "closed" /\ last = "initial"
Open == /\ page = "closed" /\ page' = "root" /\ last' = "open"
Group == /\ page = "root" /\ page' \in {"tools", "site", "library"} /\ last' = "group"
Back == /\ page \in {"tools", "site", "library"} /\ page' = "root" /\ last' = "back"
Close == /\ page # "closed" /\ page' = "closed" /\ last' = "close"
Next == Open \/ Group \/ Back \/ Close
Spec == Init /\ [][Next]_vars
TypeOK == page \in {"closed", "root", "tools", "site", "library"}
BackReturns == last = "back" => page = "root"
OpenAtRoot == last = "open" => page = "root"
=============================================================================
