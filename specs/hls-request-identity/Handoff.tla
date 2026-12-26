--------------------------- MODULE Handoff ---------------------------
EXTENDS Naturals
\* Select is an explicit picker occurrence; Probe and ProbeDone map to the sheet's token,
\* Relink/Open/Complete to the scoped handoff, and Tap to the Found tray.
\* selectStream creates the occurrence; title updates retain it and each explicit opening replaces it.
CONSTANT Broken
VARIABLES selection, handoff, download, probeOwner, relinkOwner, relinkDownload, relinkSelection, nameOwner, accepted, cleared, opened, refresh, staleDispatch
vars == <<selection, handoff, download, probeOwner, relinkOwner, relinkDownload, relinkSelection, nameOwner, accepted, cleared, opened, refresh, staleDispatch>>
Init == /\ selection = 1 /\ handoff = 1 /\ download = 1
        /\ probeOwner = 0 /\ relinkOwner = 0 /\ relinkDownload = 0 /\ relinkSelection = 0
        /\ nameOwner = 1 /\ accepted = 0 /\ cleared = 0 /\ opened = FALSE /\ refresh = "idle" /\ staleDispatch = FALSE
Select == /\ selection = 1 /\ selection' = 2 /\ nameOwner' = IF Broken = "name" THEN nameOwner ELSE 2
          /\ accepted' = 0 /\ UNCHANGED <<handoff, download, probeOwner, relinkOwner, relinkDownload, relinkSelection, cleared, opened, refresh, staleDispatch>>
Probe == /\ probeOwner' = selection /\ UNCHANGED <<selection, handoff, download, relinkOwner, relinkDownload, relinkSelection, nameOwner, accepted, cleared, opened, refresh, staleDispatch>>
ProbeDone == /\ probeOwner # 0 /\ accepted' = IF probeOwner = selection \/ Broken = "probe" THEN probeOwner ELSE accepted
             /\ UNCHANGED <<selection, handoff, download, probeOwner, relinkOwner, relinkDownload, relinkSelection, nameOwner, cleared, opened, refresh, staleDispatch>>
Relink == /\ refresh = "idle" /\ relinkOwner' = handoff /\ relinkDownload' = download
          /\ relinkSelection' = selection /\ refresh' = "headers"
          /\ UNCHANGED <<selection, handoff, download, probeOwner, nameOwner, accepted, cleared, opened, staleDispatch>>
Open(d) == /\ handoff = 1 /\ d \in {1, 2} /\ handoff' = 2 /\ download' = d /\ cleared' = 0
           /\ UNCHANGED <<selection, probeOwner, relinkOwner, relinkDownload, relinkSelection, nameOwner, accepted, opened, refresh, staleDispatch>>
OwnerCurrent == relinkOwner = handoff /\ relinkDownload = download /\ relinkSelection = selection
Dispatch ==
  /\ refresh = "headers"
  /\ OwnerCurrent \/ Broken = "dispatch"
  /\ refresh' = "sent"
  /\ staleDispatch' = (staleDispatch \/ ~OwnerCurrent)
  /\ UNCHANGED <<selection, handoff, download, probeOwner, relinkOwner, relinkDownload, relinkSelection, nameOwner, accepted, cleared, opened>>
Complete ==
  /\ refresh = "sent" /\ refresh' = "idle"
  /\ cleared' = IF OwnerCurrent \/ Broken = "relink" THEN relinkOwner ELSE cleared
  /\ UNCHANGED <<selection, handoff, download, probeOwner, relinkOwner, relinkDownload, relinkSelection, nameOwner, accepted, opened, staleDispatch>>
Tap == /\ opened' = (Broken = "alias") /\ UNCHANGED <<selection, handoff, download, probeOwner, relinkOwner, relinkDownload, relinkSelection, nameOwner, accepted, cleared, refresh, staleDispatch>>
Next == Select \/ Probe \/ ProbeDone \/ Relink \/ (\E d \in {1, 2}: Open(d)) \/ Dispatch \/ Complete \/ Tap
Spec == Init /\ [][Next]_vars
CurrentProbe == accepted = 0 \/ accepted = selection
CurrentName == nameOwner = selection
CurrentHandoff == cleared = 0 \/ cleared = handoff
NoAlias == ~opened
CurrentDispatch == ~staleDispatch
=============================================================================
