----------------------------- MODULE WebSources -----------------------------
VARIABLES state, kind, sent, background
vars == <<state, kind, sent, background>>

Init == /\ state = "absent"
        /\ kind = "none"
        /\ background = FALSE
        /\ sent = "nothing"

Save == /\ state = "absent"
        /\ background' = FALSE
        /\ state' = "off"
        /\ kind' \in {"directory", "search"}
        /\ sent' = "nothing"

Toggle == /\ state # "absent"
          /\ state' = IF state = "off" THEN "on" ELSE "off"
          /\ background' = FALSE
          /\ UNCHANGED kind
          /\ sent' = "nothing"

Remove == /\ state # "absent"
          /\ state' = "absent"
          /\ kind' = "none"
          /\ background' = FALSE
          /\ sent' = "nothing"

Test == /\ state # "absent"
        /\ background' = FALSE
        /\ sent' = IF kind = "search" THEN "sample" ELSE "page"
        /\ UNCHANGED <<state, kind>>

Request(origin) ==
  /\ background' = (origin = "background")
  /\ sent' = IF origin = "foreground" /\ state = "on"
                THEN IF kind = "search" THEN "query" ELSE "page"
                ELSE "nothing"
  /\ UNCHANGED <<state, kind>>

Next == Save \/ Toggle \/ Remove \/ Test \/ Request("foreground") \/ Request("background")
Spec == Init /\ [][Next]_vars
TypeOK == /\ state \in {"absent", "on", "off"}
          /\ background \in BOOLEAN
          /\ kind \in {"none", "directory", "search"}
          /\ sent \in {"nothing", "page", "sample", "query"}
ExplicitConsent == sent = "query" => state = "on"
LocalFilter == sent \in {"sample", "query"} => kind = "search"
NoDeletedRequests == state = "absent" => sent = "nothing"
BackgroundQuiet == background => sent = "nothing"
=============================================================================
