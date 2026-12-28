------------------------------ MODULE StreamName ------------------------------
CONSTANT Design
VARIABLES owner, edited, name, lost
vars == <<owner, edited, name, lost>>
Init == /\ owner = 1 /\ edited = FALSE /\ name = "default" /\ lost = FALSE
Edit == /\ owner = 1 /\ ~edited
        /\ edited' = TRUE /\ name' = "custom" /\ UNCHANGED <<owner, lost>>
Retry == /\ IF Design = "reset" THEN
               /\ lost' = (lost \/ edited) /\ edited' = FALSE /\ name' = "default"
             ELSE /\ UNCHANGED <<edited, name, lost>>
         /\ UNCHANGED owner
Select == /\ owner = 1 /\ owner' = 2 /\ edited' = FALSE /\ name' = "default" /\ UNCHANGED lost
Next == Edit \/ Retry \/ Select
Spec == Init /\ [][Next]_vars
Preserved == ~lost
Fresh == owner = 2 => (~edited /\ name = "default")
=============================================================================
