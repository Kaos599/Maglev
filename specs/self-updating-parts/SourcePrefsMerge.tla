---- MODULE SourcePrefsMerge ----
CONSTANT Optimistic
VARIABLES diskSerial, cachedSerial, readReady, sessionOff
vars == <<diskSerial, cachedSerial, readReady, sessionOff>>
Init == /\ diskSerial = 2 /\ cachedSerial = 0 /\ readReady = FALSE /\ sessionOff = FALSE
Read == /\ ~readReady /\ readReady' = TRUE /\ cachedSerial' = diskSerial
        /\ UNCHANGED <<diskSerial, sessionOff>>
TurnOff == /\ ~sessionOff /\ sessionOff' = TRUE
           /\ diskSerial' = IF readReady \/ Optimistic THEN cachedSerial ELSE diskSerial
           /\ UNCHANGED <<cachedSerial, readReady>>
Next == Read \/ TurnOff
Spec == Init /\ [][Next]_vars
StoredSourcesPreserved == diskSerial = 2
====
