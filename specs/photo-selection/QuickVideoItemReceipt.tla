---- MODULE QuickVideoItemReceipt ----
CONSTANT Design
VARIABLES phase, receipt, reused, ordinary, identified, failed
vars == <<phase, receipt, reused, ordinary, identified, failed>>

Init ==
    /\ phase = "ready"
    /\ receipt \in {"sameItemNewUrl", "otherItem", "unknownItem"}
    /\ reused = FALSE /\ ordinary \in BOOLEAN /\ identified \in BOOLEAN
    /\ failed = {"implicit", "wholePost"}

CheckItem ==
    /\ phase = "ready" /\ phase' = "checked"
    /\ reused' = IF Design = "page" THEN TRUE
                 ELSE IF Design = "url" THEN FALSE
                 ELSE (ordinary \/ identified) /\ receipt = "sameItemNewUrl"
    /\ UNCHANGED <<ordinary, identified, failed, receipt>>

SaveVideo ==
    /\ phase = "checked"
    /\ phase' = IF ordinary \/ identified \/ Design = "saveUnknown" THEN "done" ELSE "refused"
    /\ failed' = IF ordinary /\ Design # "alwaysDistinct" THEN failed \ {"implicit"} ELSE failed
    /\ UNCHANGED <<ordinary, identified, receipt, reused>>

Next == CheckItem \/ SaveVideo
Spec == Init /\ [][Next]_vars
ExactItem == phase # "ready" => (reused = ((ordinary \/ identified) /\ receipt = "sameItemNewUrl"))
ClearsSameRequest == phase = "done" => (failed = IF ordinary THEN {"wholePost"} ELSE {"implicit", "wholePost"})
RequiresIdentity == phase = "done" => ordinary \/ identified
====
