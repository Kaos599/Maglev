---------------------------- MODULE BoundCopy ----------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, setting, rejected, drive, admitted, debt, roomy
vars == <<phase, setting, rejected, drive, admitted, debt, roomy>>
Init == /\ roomy \in {"A", "B"}
        /\ phase = "published" /\ setting = "A" /\ rejected = "none"
        /\ drive = "none" /\ admitted = FALSE /\ debt = 0
Change == /\ phase = "published" /\ setting' = "B"
          /\ UNCHANGED <<phase, rejected, drive, admitted, debt, roomy>>
Expand == /\ phase = "published" /\ phase' = "active"
          /\ drive' = IF Design = "default" THEN setting ELSE "A"
          /\ admitted' = (drive' = roomy)
          /\ debt' = 5 /\ UNCHANGED <<setting, rejected, roomy>>
Finish == /\ phase = "active" /\ admitted /\ phase' = "finished"
          /\ rejected' \in {"none","A","B"}
          /\ debt' = IF rejected' = drive /\ Design # "retain" THEN 0 ELSE 5
          /\ UNCHANGED <<setting, drive, admitted, roomy>>
Next == Change \/ Expand \/ Finish \/ ((phase = "finished" \/ ~admitted) /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
Bound == phase = "active" => drive = "A" /\ (admitted = (roomy = "A")) /\ debt = 5
Scoped == phase = "finished" => debt = (IF rejected = "A" THEN 0 ELSE 5)
=============================================================================
