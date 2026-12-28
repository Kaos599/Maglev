------------------------ MODULE TargetIntegrity ------------------------
CONSTANT Broken
VARIABLES source, input, archive, submitted, omitted, done
vars == <<source, input, archive, submitted, omitted, done>>

Init == /\ source \in {"export", "legacy"}
        /\ input \in IF source = "export" THEN {"safe", "private", "unproven"} ELSE {"safe", "private"}
        /\ archive = IF source = "legacy" THEN input ELSE "none"
        /\ submitted = "none"
        /\ omitted = 0
        /\ done = FALSE

Export == /\ source = "export" /\ archive = "none" /\ omitted = 0
          /\ archive' = IF input = "safe" THEN input
                        ELSE IF Broken = "exportRewrite" \/ (input = "unproven" /\ Broken = "assumeProof")
                        THEN "changed" ELSE "none"
          /\ omitted' = IF archive' = "none" THEN 1 ELSE 0
          /\ UNCHANGED <<source, input, submitted, done>>

Restore == /\ ~done
           /\ archive # "none" \/ omitted = 1
           /\ submitted' = IF archive = "private"
                           THEN IF Broken = "legacyRewrite" THEN "changed" ELSE "none"
                           ELSE archive
           /\ omitted' = IF archive = "private" /\ submitted' = "none" THEN 1
                         ELSE IF Broken = "loseCount" THEN 0 ELSE omitted
           /\ done' = TRUE
           /\ UNCHANGED <<source, input, archive>>

Spec == Init /\ [][Export \/ Restore \/ (done /\ UNCHANGED vars)]_vars
ExactTarget == submitted # "none" => submitted = input
ExportNoSecrets == source = "export" => archive # "private"
EachAccounted == done => IF submitted = "none" THEN omitted = 1 ELSE omitted = 0
=============================================================================
