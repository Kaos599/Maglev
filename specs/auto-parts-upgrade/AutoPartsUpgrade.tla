-------------------------- MODULE AutoPartsUpgrade --------------------------
EXTENDS Naturals
CONSTANT ForgetClaim
VARIABLES manual, eligible, pending, shown, offers
vars == <<manual, eligible, pending, shown, offers>>

Init ==
  /\ manual \in BOOLEAN
  /\ eligible \in BOOLEAN
  /\ pending \in BOOLEAN
  /\ shown = FALSE
  /\ offers = 0

ReadyFile ==
  /\ ~shown
  /\ eligible' \in BOOLEAN
  /\ UNCHANGED <<manual, pending, shown, offers>>

Claim ==
  /\ eligible /\ pending /\ ~shown
  /\ pending' = ForgetClaim
  /\ shown' = manual
  /\ offers' = IF manual THEN offers + 1 ELSE offers
  /\ UNCHANGED <<eligible, manual>>

Dismiss ==
  /\ shown
  /\ shown' = FALSE
  /\ UNCHANGED <<manual, eligible, pending, offers>>

UseAuto ==
  /\ shown
  /\ manual' = FALSE
  /\ shown' = FALSE
  /\ UNCHANGED <<eligible, pending, offers>>

Next == ReadyFile \/ Claim \/ Dismiss \/ UseAuto
Spec == Init /\ [][Next]_vars
Once == offers <= 1
OnlyManual == shown => manual /\ eligible
=============================================================================
