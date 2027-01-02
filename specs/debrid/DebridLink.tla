------------------------------ MODULE DebridLink ------------------------------
EXTENDS Naturals

(* Debrid-Link has no cache query and Maglev has no authority to remove a
   transfer from the account. A transfer can remain after any local exit. *)

VARIABLES account, source, phase, copy, approved, removeDone
vars == <<account, source, phase, copy, approved, removeDone>>

Init ==
  /\ account = FALSE
  /\ source = "none"
  /\ phase = "none"
  /\ copy \in {"none", "fetching", "ready"}
  /\ approved = FALSE
  /\ removeDone \in BOOLEAN

Connect ==
  /\ ~account
  /\ account' = TRUE
  /\ UNCHANGED <<source, phase, copy, approved, removeDone>>

Select ==
  /\ account /\ phase = "none"
  /\ source' \in {"magnet", "torrent"}
  /\ phase' = "adding"
  /\ UNCHANGED <<account, copy, approved, removeDone>>

List ==
  /\ account /\ phase = "adding"
  /\ phase' = CASE copy = "ready" -> "ready"
                [] approved /\ copy = "fetching" -> "cloud"
                [] OTHER -> "ask"
  /\ UNCHANGED <<account, source, copy, approved, removeDone>>

Approve ==
  /\ account /\ phase = "ask"
  /\ approved' = TRUE
  /\ phase' = IF copy = "none" THEN "adding" ELSE "cloud"
  /\ UNCHANGED <<account, source, copy, removeDone>>

Create ==
  /\ account /\ phase = "adding" /\ approved /\ copy = "none"
  /\ copy' = "fetching"
  /\ phase' = "cloud"
  /\ UNCHANGED <<account, source, approved, removeDone>>

Poll ==
  /\ account /\ phase = "cloud"
  /\ copy' = "ready"
  /\ phase' = "ready"
  /\ UNCHANGED <<account, source, approved, removeDone>>

Download ==
  /\ account /\ phase = "ready"
  /\ phase' = "downloading"
  /\ UNCHANGED <<account, source, copy, approved, removeDone>>

Finish ==
  /\ phase = "downloading"
  /\ phase' = "done"
  /\ UNCHANGED <<account, source, copy, approved, removeDone>>

Cancel ==
  /\ phase \in {"adding", "ask", "cloud", "ready", "downloading"}
  /\ phase' = "cancelled"
  /\ UNCHANGED <<account, source, copy, approved, removeDone>>

Disconnect ==
  /\ account
  /\ account' = FALSE
  /\ phase' = IF phase \in {"none", "done", "cancelled"} THEN phase ELSE "cancelled"
  /\ UNCHANGED <<source, copy, approved, removeDone>>

ChangeCleanupSetting ==
  /\ removeDone' = ~removeDone
  /\ UNCHANGED <<account, source, phase, copy, approved>>

Next ==
  Connect \/ Select \/ List \/ Approve \/ Create \/ Poll \/ Download
  \/ Finish \/ Cancel \/ Disconnect \/ ChangeCleanupSetting

Spec == Init /\ [][Next]_vars

ExplicitSelection == phase # "none" => source \in {"magnet", "torrent"}
ActiveAccount == phase \in {"adding", "ask", "cloud", "ready", "downloading"} => account
FetchApproved == phase = "cloud" => approved
DownloadReady == phase \in {"downloading", "done"} => copy = "ready"
RetainsRemoteCopy == [] [copy # "none" => copy' # "none"]_vars
=============================================================================
