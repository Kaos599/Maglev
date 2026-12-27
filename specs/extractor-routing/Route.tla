--------------------------- MODULE Route ---------------------------
EXTENDS Naturals
CONSTANT DESIGN
VARIABLES kind, publicPage, privateTab, denied, consent, installed, indexed, match, read
vars == <<kind, publicPage, privateTab, denied, consent, installed, indexed, match, read>>

Init ==
  /\ kind \in {"page", "file", "cloud", "stream", "magnet"}
  /\ publicPage \in BOOLEAN /\ privateTab \in {"regular", "private", "unknown"} /\ denied \in BOOLEAN
  /\ consent = FALSE /\ installed = 1 /\ indexed = 1
  /\ match \in {"specific", "unknown"} /\ read = "none"

Choose == /\ ~consent /\ consent' = TRUE
          /\ UNCHANGED <<kind, publicPage, privateTab, denied, installed, indexed, match, read>>
Update == /\ read = "none" /\ installed = 1 /\ installed' = 2
          /\ UNCHANGED <<kind, publicPage, privateTab, denied, consent, indexed, match, read>>
Rollback == /\ read = "none" /\ installed = 2 /\ installed' = 1
            /\ UNCHANGED <<kind, publicPage, privateTab, denied, consent, indexed, match, read>>
Index == /\ read = "none" /\ indexed # installed /\ indexed' = installed
         /\ match' \in {"specific", "unknown"}
         /\ UNCHANGED <<kind, publicPage, privateTab, denied, consent, installed, read>>
Read ==
  /\ read = "none" /\ kind = "page"
  /\ publicPage \/ DESIGN = "nonpublic"
  /\ consent \/ DESIGN = "noConsent"
  /\ privateTab = "regular" \/ DESIGN = "private"
  /\ ~denied \/ DESIGN = "denied"
  /\ indexed = installed \/ DESIGN = "stale"
  /\ read' = IF match = "specific" THEN "specific" ELSE "generic"
  /\ UNCHANGED <<kind, publicPage, privateTab, denied, consent, installed, indexed, match>>
Finish == /\ read # "none" /\ read' = "none"
          /\ UNCHANGED <<kind, publicPage, privateTab, denied, consent, installed, indexed, match>>
Next == Choose \/ Update \/ Rollback \/ Index \/ Read \/ Finish
Spec == Init /\ [][Next]_vars

Eligible == read # "none" => kind = "page" /\ publicPage /\ consent /\ privateTab = "regular" /\ ~denied
CurrentIndex == read # "none" => indexed = installed
=============================================================================
