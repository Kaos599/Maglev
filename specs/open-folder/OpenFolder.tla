---- MODULE OpenFolder ----
CONSTANT Design
VARIABLES modern, location, grant, route, target
vars == <<modern,location,grant,route,target>>
Staged == {"record","picked","lost","sibling"}
Expected == CASE location = "record" -> "A/Apps"
              [] location = "picked" -> "A"
              [] location \in {"lost","sibling"} -> "none"
              [] OTHER -> location
Init == /\ modern \in BOOLEAN /\ grant \in BOOLEAN
        /\ location \in Staged \cup {"phone","card","moved"}
        /\ route = "resolve" /\ target = "none"
Resolve ==
    /\ route = "resolve"
    /\ LET selected == IF location \in Staged /\ Design = "default" THEN "B"
                       ELSE IF location = "lost" /\ Design = "private" THEN "staging"
                       ELSE IF location = "sibling" /\ Design = "fold" THEN "A/apps"
                       ELSE Expected
           allow == (modern \/ Design = "old") /\ selected # "none"
                 /\ (location \notin Staged \/ grant \/ Design = "revoked")
       IN /\ route' = IF allow THEN "view" ELSE "downloads"
          /\ target' = IF allow THEN selected ELSE "none"
    /\ UNCHANGED <<modern,location,grant>>
Launch ==
    /\ route \in {"view","picker","downloads"}
    /\ route' \in {"done", CASE route = "view" -> "picker"
                             [] route = "picker" -> "downloads"
                             [] OTHER -> "error"}
    /\ target' = IF route' = "picker" THEN target ELSE "none"
    /\ UNCHANGED <<modern,location,grant>>
Finished == route \in {"done","error"}
Spec == Init /\ [][Resolve \/ Launch \/ (Finished /\ UNCHANGED vars)]_vars
        /\ WF_vars(Resolve) /\ WF_vars(Launch)
Exact == route \in {"view","picker"} => target = Expected /\ target # "none"
Consent == location \in Staged /\ ~grant => target = "none"
Legacy == ~modern => route \notin {"view","picker"}
Attempt == (modern /\ Expected # "none" /\ (location \notin Staged \/ grant)) => <>(route = "view")
Terminates == <>Finished
====
