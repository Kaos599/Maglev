--------------------------- MODULE Handoff ---------------------------
EXTENDS Naturals
\* Select is an explicit picker occurrence; Probe and ProbeDone map to the sheet's token,
\* Relink/Open/Complete to the scoped handoff, and Tap to the Found tray.
\* selectStream creates the occurrence; title updates retain it and each explicit opening replaces it.
CONSTANT Broken
VARIABLES selection, handoff, download, probeOwner, relinkOwner, relinkDownload, relinkSelection, nameOwner, accepted, cleared, opened, refresh, staleDispatch, retired, lostConfirmation
vars == <<selection, handoff, download, probeOwner, relinkOwner, relinkDownload, relinkSelection, nameOwner, accepted, cleared, opened, refresh, staleDispatch, retired, lostConfirmation>>
Init == /\ selection = 1 /\ handoff = 1 /\ download = 1
        /\ probeOwner = 0 /\ relinkOwner = 0 /\ relinkDownload = 0 /\ relinkSelection = 0
        /\ nameOwner = 1 /\ accepted = 0 /\ cleared = 0 /\ opened = FALSE /\ refresh = "idle" /\ staleDispatch = FALSE /\ retired = FALSE /\ lostConfirmation = FALSE
Select == /\ selection = 1 /\ selection' = 2 /\ nameOwner' = IF Broken = "name" THEN nameOwner ELSE 2
          /\ accepted' = 0 /\ UNCHANGED <<handoff, download, probeOwner, relinkOwner, relinkDownload, relinkSelection, cleared, opened, refresh, staleDispatch, retired, lostConfirmation>>
Probe == /\ probeOwner' = selection /\ UNCHANGED <<selection, handoff, download, relinkOwner, relinkDownload, relinkSelection, nameOwner, accepted, cleared, opened, refresh, staleDispatch, retired, lostConfirmation>>
ProbeDone == /\ probeOwner # 0 /\ accepted' = IF probeOwner = selection \/ Broken = "probe" THEN probeOwner ELSE accepted
             /\ UNCHANGED <<selection, handoff, download, probeOwner, relinkOwner, relinkDownload, relinkSelection, nameOwner, cleared, opened, refresh, staleDispatch, retired, lostConfirmation>>
Relink == /\ refresh = "idle" /\ relinkOwner' = handoff /\ relinkDownload' = download
          /\ relinkSelection' = selection /\ refresh' = "headers" /\ retired' = FALSE
          /\ UNCHANGED <<selection, handoff, download, probeOwner, nameOwner, accepted, cleared, opened, staleDispatch, lostConfirmation>>
Open(d) == /\ handoff = 1 /\ d \in {1, 2} /\ handoff' = 2 /\ download' = d /\ cleared' = 0
           /\ UNCHANGED <<selection, probeOwner, relinkOwner, relinkDownload, relinkSelection, nameOwner, accepted, opened, refresh, staleDispatch, retired, lostConfirmation>>
OwnerCurrent == relinkOwner = handoff /\ relinkDownload = download /\ relinkSelection = selection
Dispatch ==
  /\ refresh = "headers"
  /\ OwnerCurrent \/ Broken = "dispatch"
  /\ refresh' = "sent"
  /\ staleDispatch' = (staleDispatch \/ ~OwnerCurrent)
  /\ UNCHANGED <<selection, handoff, download, probeOwner, relinkOwner, relinkDownload, relinkSelection, nameOwner, accepted, cleared, opened, retired, lostConfirmation>>
Retire ==
  /\ refresh = "sent" /\ OwnerCurrent /\ ~retired
  /\ retired' = TRUE
  /\ UNCHANGED <<selection, handoff, download, probeOwner, relinkOwner, relinkDownload, relinkSelection, nameOwner, accepted, cleared, opened, refresh, staleDispatch, lostConfirmation>>
CanConfirm == (OwnerCurrent /\ (~retired \/ Broken # "retirement")) \/ Broken = "relink"
Complete ==
  /\ refresh = "sent" /\ refresh' = "idle"
  /\ cleared' = IF CanConfirm THEN relinkOwner ELSE cleared
  /\ lostConfirmation' = (lostConfirmation \/ (OwnerCurrent /\ ~CanConfirm))
  /\ UNCHANGED <<selection, handoff, download, probeOwner, relinkOwner, relinkDownload, relinkSelection, nameOwner, accepted, opened, staleDispatch, retired>>
Tap == /\ opened' = (Broken = "alias") /\ UNCHANGED <<selection, handoff, download, probeOwner, relinkOwner, relinkDownload, relinkSelection, nameOwner, accepted, cleared, refresh, staleDispatch, retired, lostConfirmation>>
Next == Select \/ Probe \/ ProbeDone \/ Relink \/ (\E d \in {1, 2}: Open(d)) \/ Dispatch \/ Retire \/ Complete \/ Tap
Spec == Init /\ [][Next]_vars
CurrentProbe == accepted = 0 \/ accepted = selection
CurrentName == nameOwner = selection
CurrentHandoff == cleared = 0 \/ cleared = handoff
NoAlias == ~opened
CurrentDispatch == ~staleDispatch
KeepsConfirmation == ~lostConfirmation
=============================================================================
