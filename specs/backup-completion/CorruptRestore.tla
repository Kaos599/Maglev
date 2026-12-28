---------------------------- MODULE CorruptRestore ----------------------------
CONSTANT Broken
VARIABLES source, outcome, written, complete
vars == <<source, outcome, written, complete>>
Init == /\ source \in {"valid", "corruptTransfer", "corruptStats", "conflictingSelection", "ignoredHistory", "ignoredStats", "ignoredStatsDetail", "unsafeStatsDetail", "conflictingStatsMonth", "unsafeStatsSum", "invalidRawCounter", "conflictingStatsDetail"}
        /\ outcome = "pending" /\ written = FALSE /\ complete = FALSE
Restore == /\ outcome = "pending"
           /\ outcome' = "shown"
           /\ written' = (source = "valid" \/
                            (source # "valid" /\ Broken = "write"))
           /\ complete' = (source = "valid" \/ Broken = "success")
           /\ UNCHANGED source
Spec == Init /\ [][Restore]_vars
PreserveLocal == source # "valid" => ~written
ReportIncomplete == outcome = "shown" /\ source # "valid" => ~complete
=============================================================================
