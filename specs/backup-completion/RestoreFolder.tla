--------------------------- MODULE RestoreFolder ---------------------------
CONSTANT Broken
VARIABLES destination, route, disclosed
vars == <<destination, route, disclosed>>
Unverified == {"missingStage", "unverifiedStage", "lostPick", "readOnly"}
Init == /\ destination \in Unverified \cup {"direct", "picked", "activeStage", "missingFolder"}
        /\ route = "checking" /\ disclosed = FALSE
Decide == /\ route = "checking"
          /\ route' = CASE destination \in Unverified -> IF Broken = "redirect" THEN "default" ELSE "review"
                         [] destination = "activeStage" /\ Broken = "exact" -> "exact"
                         [] destination \in {"activeStage", "missingFolder"} -> "default"
                         [] OTHER -> "exact"
          /\ disclosed' = (route' # "exact" /\ Broken # "silent")
          /\ UNCHANGED destination
Spec == Init /\ [][Decide]_vars
NoReassignment == destination \in Unverified => route \in {"checking", "review"}
KeepBinding == destination \in {"picked", "direct"} => route \in {"checking", "exact"}
DefaultAdmission == destination = "activeStage" => route \in {"checking", "default"}
VisibleDecision == route \in {"default", "review"} => disclosed
=============================================================================
