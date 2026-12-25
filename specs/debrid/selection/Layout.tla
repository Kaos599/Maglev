---- MODULE Layout ----
CONSTANT Design
VARIABLES original, saved, phase, nextRoot
vars == <<original, saved, phase, nextRoot>>
Init == /\ original \in {"Show", "Common"} /\ saved = original
        /\ phase = "firstChild" /\ nextRoot = ""
Resend == /\ phase = "firstChild" /\ phase' = "emptyList"
          /\ saved' = IF Design = "forget" THEN "" ELSE saved
          /\ UNCHANGED <<original, nextRoot>>
Reload == /\ phase = "emptyList" /\ phase' = "restored"
          /\ UNCHANGED <<original, saved, nextRoot>>
Relist == /\ phase \in {"emptyList", "restored"} /\ phase' = "secondChild"
          /\ \E suggested \in {"A", "Replacement"} :
               nextRoot' = IF saved = "" THEN suggested ELSE saved
          /\ UNCHANGED <<original, saved>>
Spec == Init /\ [][Resend \/ Reload \/ Relist \/ UNCHANGED vars]_vars
        /\ WF_vars(Resend) /\ WF_vars(Relist)
SameRoot == phase = "secondChild" => nextRoot = original
Continues == <>(phase = "secondChild")
====
