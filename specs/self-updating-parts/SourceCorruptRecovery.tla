---- MODULE SourceCorruptRecovery ----
EXTENDS Naturals

CONSTANT SkipBackup
VARIABLES record, preserved, choice, knownChoice, storedChoice, trustedSerial, storedSerial
vars == <<record, preserved, choice, knownChoice, storedChoice, trustedSerial, storedSerial>>

Init == /\ record \in {"unreadable", "malformed"}
        /\ preserved = FALSE
        /\ choice = "none" /\ knownChoice \in {"off", "on", "unknown"} /\ storedChoice = "unknown"
        /\ trustedSerial \in 0..1 /\ storedSerial = 0

RequestChoice == /\ choice = "none" /\ record # "repaired"
                 /\ choice' \in {"off", "on"}
                 /\ UNCHANGED <<record, preserved, knownChoice, storedChoice, trustedSerial, storedSerial>>
Preserve == /\ record = "malformed" /\ ~preserved /\ preserved' = TRUE
            /\ UNCHANGED <<record, choice, knownChoice, storedChoice, trustedSerial, storedSerial>>
ChoiceAfterRepair == IF choice # "none" THEN choice ELSE IF knownChoice = "on" THEN "on" ELSE "off"
Repair == /\ record = "malformed" /\ (preserved \/ SkipBackup)
          /\ record' = "repaired"
          /\ storedChoice' = ChoiceAfterRepair
          /\ \/ /\ choice # "none" /\ storedSerial' = trustedSerial
             \/ storedSerial' \in (IF trustedSerial = 0 THEN 1 ELSE trustedSerial)..2
          /\ UNCHANGED <<choice, preserved, knownChoice, trustedSerial>>

Next == RequestChoice \/ Preserve \/ Repair
Spec == Init /\ [][Next]_vars
PreserveBeforeRepair == record = "repaired" => preserved
NoRollback == record = "repaired" => storedSerial >= trustedSerial
NoImplicitOptIn == storedChoice = "on" => choice = "on" \/ (choice = "none" /\ knownChoice = "on")
====
