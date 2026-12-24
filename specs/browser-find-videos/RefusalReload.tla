--------------------------- MODULE RefusalReload ---------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, kind, grant, opened
vars == <<phase, kind, grant, opened>>
Init == /\ phase = "blocked" /\ kind \in {"exact", "fragment", "changed", "replaced", "stop", "early", "otherFirst"}
        /\ grant = FALSE /\ opened = 0
Retry == /\ phase = "blocked"
         /\ phase' = IF kind = "early" THEN (IF Design = "dismiss" THEN "blank" ELSE "retained")
                      ELSE IF kind = "fragment" /\ Design = "typed" THEN "blank" ELSE "requested"
         /\ grant' = (kind # "early" /\ (kind # "otherFirst" \/ Design # "spend")) /\ UNCHANGED <<kind, opened>>
Request == /\ phase = "requested" /\ phase' = "again"
           /\ opened' = IF grant /\ (kind \in {"exact", "fragment", "otherFirst"} \/
                         (Design = "urlOnly" /\ kind = "replaced")) THEN 1 ELSE 0
           /\ grant' = (Design = "sticky") /\ UNCHANGED kind
Again == /\ phase = "again" /\ phase' = "end"
         /\ opened' = IF grant THEN opened + 1 ELSE opened
         /\ grant' = FALSE /\ UNCHANGED kind
Next == Retry \/ Request \/ Again \/ (phase \in {"blank","end","retained"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Retry) /\ WF_vars(Request) /\ WF_vars(Again)
OwnVisit == opened = 0 \/ kind \in {"exact","fragment","otherFirst"}
KeepEarly == kind = "early" => phase # "blank"
OnlyOnce == opened <= 1
Recovery == kind \in {"exact","fragment","otherFirst"} /\ phase \in {"blank","end","retained"} => opened > 0
Settled == <>(phase \in {"blank","end","retained"})
=============================================================================
