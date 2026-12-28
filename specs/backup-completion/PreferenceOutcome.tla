---------------------- MODULE PreferenceOutcome ----------------------
CONSTANT Broken
VARIABLES incoming, local, wrote, same, full
vars == <<incoming, local, wrote, same, full>>
Init == /\ incoming \in {"valid", "malformed", "mixed", "absent", "empty", "protected"}
        /\ local \in {"known", "unknown"}
        /\ wrote = FALSE /\ same = TRUE /\ full = FALSE
NoPortable == incoming \in {"empty", "protected"}
Write == /\ (incoming \in {"valid", "mixed"} \/ (NoPortable /\ Broken = "empty"))
         /\ (local = "known" \/ Broken = "erase")
         /\ wrote' = TRUE /\ same' = (Broken # "default" /\ ~(incoming = "mixed" /\ Broken = "normalize"))
         /\ UNCHANGED <<incoming, local, full>>
Report == /\ full' = ((wrote /\ (incoming = "valid" \/ NoPortable)) \/ incoming = "absent" \/ (incoming = "malformed" /\ Broken = "hide"))
          /\ UNCHANGED <<incoming, local, wrote, same>>
Next == Write \/ Report
Spec == Init /\ [][Next]_vars
KeepUnknown == local = "unknown" => ~wrote
KeepAbsent == same
RequirePortable == NoPortable => (~wrote /\ ~full)
DiscloseMalformed == incoming \in {"malformed", "mixed"} => ~full
=====================================================================
