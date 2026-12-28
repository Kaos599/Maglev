----------------------- MODULE SettingsOutcome -----------------------
CONSTANT Broken
VARIABLES source, destination, pref, phase, wrote, credit, finished
vars == <<source, destination, pref, phase, wrote, credit, finished>>
Init == /\ source \in {"portable", "rejected", "protected", "absent"}
        /\ destination \in {"readable", "unknownFields", "writeError"}
        /\ pref \in BOOLEAN
        /\ phase = "selected" /\ wrote = FALSE /\ credit = FALSE /\ finished = FALSE
CanWrite == source = "portable" /\
            (destination = "readable" \/ (destination = "unknownFields" /\ Broken = "drop"))
Write == /\ phase = "selected" /\ phase' = "applied"
         /\ wrote' = CanWrite
         /\ credit' = (CanWrite \/ (source = "protected" /\ Broken = "credit"))
         /\ UNCHANGED <<source, destination, pref, finished>>
Report == /\ phase = "applied" /\ phase' = "shown"
          /\ finished' = (source = "absent" \/ credit \/
                          (source = "rejected" /\ pref /\ Broken = "hide"))
          /\ UNCHANGED <<source, destination, pref, wrote, credit>>
Next == Write \/ Report
Spec == Init /\ [][Next]_vars
KeepLocal == destination = "unknownFields" => ~wrote
CreditPortableWrite == credit => source = "portable" /\ wrote
ShowIncomplete == phase = "shown" /\ source # "absent" /\ ~credit => ~finished
=====================================================================
