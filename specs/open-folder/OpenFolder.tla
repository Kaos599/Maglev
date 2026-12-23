---- MODULE OpenFolder ----
CONSTANT Design
VARIABLES modern, location, grant, settings, route, target
vars == <<modern,location,grant,settings,route,target>>
Staged == {"record","previous","unbound","picked","ordinary","lost","sibling"}
Expected == CASE location = "record" -> "A/Apps"
              [] location \in {"picked","ordinary","previous"} -> "A"
              [] location \in {"lost","sibling","deleted","unbound"} -> "none"
              [] OTHER -> location
Init == /\ modern \in BOOLEAN /\ grant \in BOOLEAN
        /\ location \in Staged \cup {"phone","card","moved","deleted"}
        /\ settings = "A"
        /\ route = "resolve" /\ target = "none"
ChangeSettings ==
    /\ route = "resolve" /\ settings = "A" /\ settings' = "B"
    /\ UNCHANGED <<modern,location,grant,route,target>>
Resolve ==
    /\ route = "resolve"
    /\ LET selected == IF location \in Staged /\ Design = "default" THEN "B"
                       ELSE IF location = "lost" /\ Design = "private" THEN "staging"
                       ELSE IF location = "sibling" /\ Design = "fold" THEN "A/apps"
                       ELSE IF location = "deleted" /\ Design = "stale" THEN "card"
                       ELSE IF location \in {"previous","unbound"} /\ Design = "current" THEN "B"
                       ELSE IF location = "ordinary" /\ Design = "live" THEN settings
                       ELSE Expected
           allow == (modern \/ Design = "old") /\ selected # "none"
                 /\ (location \notin Staged \/ grant \/ Design = "revoked")
       IN /\ route' = IF allow THEN "view" ELSE "downloads"
          /\ target' = IF allow THEN selected ELSE "none"
    /\ UNCHANGED <<modern,location,grant,settings>>
Launch ==
    /\ route \in {"view","picker","downloads"}
    /\ route' \in {"done", CASE route = "view" -> "picker"
                             [] route = "picker" -> "downloads"
                             [] OTHER -> "error"}
    /\ target' = IF route' = "picker" THEN target ELSE "none"
    /\ UNCHANGED <<modern,location,grant,settings>>
Finished == route \in {"done","error"}
Spec == Init /\ [][ChangeSettings \/ Resolve \/ Launch \/ (Finished /\ UNCHANGED vars)]_vars
        /\ WF_vars(Resolve) /\ WF_vars(Launch)
Exact == route \in {"view","picker"} => target = Expected /\ target # "none"
Consent == location \in Staged /\ ~grant => target = "none"
Legacy == ~modern => route \notin {"view","picker"}
Attempt == (modern /\ Expected # "none" /\ (location \notin Staged \/ grant)) => <>(route = "view")
Terminates == <>Finished
====
