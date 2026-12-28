-------------------------- MODULE BackupPageProvenance --------------------------
EXTENDS TLC

CONSTANT Design
VARIABLES page, proof, supplied
vars == <<page, proof, supplied>>

Pages == {"none", "whole", "other", "secret"}
Clean == {"whole", "other"}
Keep(p) == IF p = "secret" THEN "whole" ELSE p

Init ==
  /\ page = "none"
  /\ proof = FALSE
  /\ supplied = "none"

Add(p) ==
  /\ page = "none"
  /\ page' = p
  /\ proof' = (p \in Clean)
  /\ supplied' = p

LoadLegacy(p) ==
  /\ page = "none"
  /\ page' = Keep(p)
  /\ proof' = (Design = "trustLegacy" /\ page' \in Clean)
  /\ supplied' = "none"

SaveAndLoad ==
  /\ page' = Keep(page)
  /\ proof' = (proof /\ page' = page)
  /\ UNCHANGED supplied

Refresh(p) ==
  /\ page # "none"
  /\ page' = p
  /\ proof' = IF Design = "trustRefresh" THEN p \in Clean ELSE proof /\ p = page
  /\ supplied' = IF p = page THEN supplied ELSE "none"

Next ==
  \/ \E p \in Pages \ {"none"}: Add(p) \/ LoadLegacy(p) \/ Refresh(p)
  \/ SaveAndLoad

Spec == Init /\ [][Next]_vars

TypeOK == page \in Pages /\ proof \in BOOLEAN /\ supplied \in Pages
OnlyWhole == proof => page \in Clean /\ page = supplied
=============================================================================
