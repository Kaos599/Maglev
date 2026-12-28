-------------------------- MODULE References --------------------------
CONSTANT Broken
VARIABLES phase, alias, localAll, target, feeds, bound, running
vars == <<phase, alias, localAll, target, feeds, bound, running>>
Init == /\ phase = "plan" /\ alias \in BOOLEAN /\ localAll \in BOOLEAN
        /\ target = {} /\ feeds = {"here", "other"} /\ bound = {} /\ running = {}
\* A unique URL either matches an existing feed with a different ID or adds a new one.
Resolve == /\ phase = "plan" /\ phase' = "resolved"
           /\ target' = IF alias THEN {"here"} ELSE {"new"}
           /\ UNCHANGED <<alias, localAll, feeds, bound, running>>
Commit == /\ phase = "resolved"
          /\ phase' = IF localAll /\ ~alias /\ Broken # "expand" THEN "failed" ELSE "saved"
          /\ feeds' = IF phase' = "failed" THEN feeds ELSE feeds \union target
          /\ bound' = IF phase' = "failed" THEN {}
                       ELSE IF Broken = "wildcard" THEN feeds' ELSE target
          /\ running' = IF Broken = "enable" THEN bound' ELSE {}
          /\ UNCHANGED <<alias, localAll, target>>
Next == Resolve \/ Commit \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
NoRebinding == phase = "saved" => bound = target /\ bound \subseteq feeds
NoExpansion == localAll => feeds = {"here", "other"}
NeedsLocalChoice == running = {}
NoPartialRules == phase = "failed" => feeds = {"here", "other"} /\ bound = {}
=============================================================================
