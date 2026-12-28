-------------------------- MODULE Recovery --------------------------
EXTENDS Naturals
CONSTANT Durable
VARIABLES primary, backup, recovered, marker, started, lost
v == <<primary, backup, recovered, marker, started, lost>>
Init == /\ lost = FALSE /\ primary = "held" /\ backup = "held" /\ recovered = FALSE /\ marker = FALSE /\ started = FALSE
FailSync == /\ primary = "held" /\ recovered = FALSE /\ started = FALSE
            /\ primary' = "newer" /\ UNCHANGED <<backup, recovered, marker, started, lost>>
Corrupt == /\ lost' = TRUE /\ primary = "newer" /\ primary' = "broken" /\ recovered' = TRUE
           /\ UNCHANGED <<backup, marker, started>>
Save == /\ recovered /\ primary' = backup /\ marker' = Durable
        /\ UNCHANGED <<recovered, backup, started, lost>>
Restart == /\ recovered' = (primary = "broken" \/ marker)
           /\ UNCHANGED <<primary, backup, marker, started, lost>>
Start == /\ recovered = FALSE /\ primary = "held" /\ started' = TRUE
         /\ UNCHANGED <<primary, backup, recovered, marker, lost>>
Next == FailSync \/ Corrupt \/ Save \/ Restart \/ Start \/ UNCHANGED v
Safe == ~(lost /\ started)
Spec == Init /\ [][Next]_v
=============================================================================
