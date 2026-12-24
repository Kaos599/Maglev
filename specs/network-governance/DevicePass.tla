---- MODULE DevicePass ----
EXTENDS Naturals
CONSTANT Design
VARIABLES required, active, pending, fault, attempts
passVars == <<required, active, pending, fault, attempts>>
Device == {"battery","charging_only","storage_full","schedule","vpn"}
\* Restored rules can coexist with startup and offline, even when no longer required.
Begin == /\ required \in SUBSET Device
         /\ active \in SUBSET (Device \cup {"offline","startup"})
         /\ active \cap {"startup","offline"} # {}
         /\ pending \in BOOLEAN /\ (pending => "startup" \in active)
         /\ fault \in (required \ active) \cup {"none"}
         /\ attempts = 0
Install == /\ required \ active # {}
           /\ fault # "failed"
           /\ \E tag \in required \ active :
                /\ active' = IF tag = fault THEN active ELSE active \cup {tag}
                /\ fault' = IF tag = fault THEN "failed" ELSE fault
           /\ UNCHANGED <<required,pending,attempts>>
\* No external event is needed. Up to three timer firings, including repeated failure.
Timer == /\ fault = "failed" /\ attempts < 3
         /\ attempts' = attempts + 1
         /\ fault' \in IF attempts' = 3 THEN {"none"} ELSE {"none","failed"}
         /\ UNCHANGED <<required,active,pending>>
RetryStop == /\ pending /\ pending' = FALSE /\ UNCHANGED <<required,active,fault,attempts>>
Release == /\ active \ required # {}
           /\ (~pending \/ active \ (required \cup {"startup"}) # {})
           /\ (required \subseteq active
               \/ (Design = "earlyOffline" /\ "offline" \in active /\ ~pending)
               \/ (Design = "failedStartup" /\ "startup" \in active /\ fault = "failed" /\ ~pending))
           /\ active' = (required \cap active) \cup (IF pending THEN {"startup"} ELSE {})
           /\ UNCHANGED <<required,pending,fault,attempts>>
Pass == Begin /\ [][Install \/ Timer \/ RetryStop \/ Release \/ (active = required /\ UNCHANGED passVars)]_passVars
        /\ WF_passVars(Install) /\ WF_passVars(Timer) /\ WF_passVars(RetryStop) /\ WF_passVars(Release)
Covered == (required \ active # {} \/ pending) => active \ required # {}
StopHeld == pending => "startup" \in active
Recovered == <>(active = required /\ ~pending)
====
