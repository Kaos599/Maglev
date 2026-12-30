--------------------- MODULE BrowserPrivateSelector ---------------------
CONSTANT EarlySwitch
VARIABLES mode, view, phase, owner, target, link
vars == <<mode, view, phase, owner, target, link>>

Modes == {"regular", "private"}
Other(m) == IF m = "regular" THEN "private" ELSE "regular"

LinkOnlyInPrivate == link = "opened" => (mode = "private" /\ owner = "private" /\ phase = "open")

TypeOK ==
  /\ link \in {"none", "pending", "opened"}
  /\ mode \in Modes
  /\ view \in {"tabs", "groups"}
  /\ phase \in {"open", "ask", "reset", "failed", "ready", "restore", "recovering", "blocked"}
  /\ owner \in Modes \cup {"none"}
  /\ target \in Modes \cup {"none"}

OnlyCurrentRows ==
  IF phase \in {"open", "ask"} THEN owner = mode ELSE owner = "none"

WaitForReset ==
  IF phase \in {"open", "restore", "recovering", "blocked"} THEN target = "none" ELSE target = Other(mode)

Init ==
  /\ link = "none"
  /\ mode \in Modes
  /\ owner = "none"
  /\ view = "tabs"
  /\ phase = "restore"
  /\ target = "none"

Recover ==
  /\ phase \in {"restore", "blocked"}
  /\ phase' = "recovering"
  /\ UNCHANGED <<mode, view, owner, target>>

RecoveryResult ==
  /\ phase = "recovering"
  /\ phase' \in {"blocked", "open"}
  /\ owner' = IF phase' = "open" THEN mode ELSE "none"
  /\ UNCHANGED <<mode, view, target>>

Refused ==
  /\ phase \in {"open", "ask"}
  /\ mode = "private"
  /\ phase' = "blocked"
  /\ owner' = "none"
  /\ target' = "none"
  /\ UNCHANGED <<mode, view>>

ChangeView ==
  /\ phase = "open"
  /\ view' = IF view = "tabs" THEN "groups" ELSE "tabs"
  /\ UNCHANGED <<mode, phase, owner, target>>

Ask ==
  /\ phase = "open"
  /\ phase' = "ask"
  /\ target' = Other(mode)
  /\ UNCHANGED <<mode, view, owner>>

Cancel ==
  /\ phase = "ask"
  /\ phase' = "open"
  /\ target' = "none"
  /\ UNCHANGED <<mode, view, owner>>

Confirm ==
  /\ phase = "ask"
  /\ phase' = "reset"
  /\ owner' = "none"
  /\ mode' = IF EarlySwitch THEN target ELSE mode
  /\ UNCHANGED <<view, target>>

ResetResult ==
  /\ phase = "reset"
  /\ phase' \in {"failed", "ready"}
  /\ UNCHANGED <<mode, view, owner, target>>

Retry ==
  /\ phase = "failed"
  /\ phase' = "reset"
  /\ UNCHANGED <<mode, view, owner, target>>

OpenDestination ==
  /\ phase = "ready"
  /\ phase' = "open"
  /\ mode' = target
  /\ owner' = target
  /\ target' = "none"
  /\ view' = "tabs"

Switch == Recover \/ Refused \/ RecoveryResult \/ ChangeView \/ Ask \/ Cancel \/ Confirm \/ ResetResult \/ Retry \/ OpenDestination
Next ==
  /\ Switch
  /\ IF phase = "open" /\ phase' = "ask" /\ target' = "private"
     THEN link' \in {"none", "pending"}
     ELSE IF link = "pending" /\ phase' \in {"reset", "ready"}
          THEN link' = "pending"
          ELSE IF link = "pending" /\ phase = "ready" /\ phase' = "open"
               THEN link' \in {"opened", "none"}
               ELSE link' = "none"
Spec == Init /\ [][Next]_vars
=========================================================================
