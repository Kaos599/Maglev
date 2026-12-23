---- MODULE HostPauseAll ----
CONSTANTS Scenario, Design

Ids == IF Scenario = "tickets" THEN {"a", "b"} ELSE {"a"}
Phases == {"waiting", "working", "saving", "paused", "running"}
VARIABLES phase, pauseTapped, owed, saved, readBeforeSave, resumeRequested, pausedByHand
vars == <<phase, pauseTapped, owed, saved, readBeforeSave, resumeRequested, pausedByHand>>

Init ==
    /\ phase = [id \in Ids |-> "waiting"]
    /\ pauseTapped = FALSE
    /\ owed = {}
    /\ saved = {}
    /\ resumeRequested = {}
    /\ pausedByHand = {}
    /\ readBeforeSave = [id \in Ids |-> {}]

TypeOK ==
    /\ phase \in [Ids -> Phases]
    /\ pauseTapped \in BOOLEAN
    /\ owed \subseteq Ids
    /\ saved \subseteq Ids
    /\ resumeRequested \subseteq Ids
    /\ pausedByHand \subseteq Ids
    /\ readBeforeSave \in [Ids -> SUBSET Ids]

MaglevBegins(id) ==
    /\ ~pauseTapped
    /\ phase[id] = "waiting"
    /\ phase' = [phase EXCEPT ![id] = "working"]
    /\ UNCHANGED <<pauseTapped, owed, saved, readBeforeSave, resumeRequested, pausedByHand>>

YouPauseAll ==
    /\ ~pauseTapped
    /\ pauseTapped' = TRUE
    /\ LET active == {id \in Ids : phase[id] = "running"}
           importing == {id \in Ids : Scenario \in {"import", "manual"} /\ phase[id] = "working" /\ id \notin pausedByHand}
       IN /\ phase' = [id \in Ids |-> IF id \in active THEN "paused" ELSE phase[id]]
          /\ owed' = owed \cup active \cup importing
          /\ saved' = saved \cup active \cup importing
    /\ UNCHANGED <<readBeforeSave, resumeRequested, pausedByHand>>

TicketGetsItsMark(id) ==
    /\ Scenario = "tickets" /\ phase[id] = "working" /\ pauseTapped
    /\ phase' = [phase EXCEPT ![id] = "saving"]
    /\ readBeforeSave' = [readBeforeSave EXCEPT ![id] = saved]
    /\ UNCHANGED <<pauseTapped, owed, saved, resumeRequested, pausedByHand>>

TicketReleasesPaused(id) ==
    /\ phase[id] = "saving"
    /\ phase' = [phase EXCEPT ![id] = "paused"]
    /\ owed' = owed \cup {id}
    /\ saved' = (IF Design = "replace" THEN readBeforeSave[id] ELSE saved) \cup {id}
    /\ UNCHANGED <<pauseTapped, readBeforeSave, resumeRequested, pausedByHand>>

WorkFinishes(id) ==
    /\ phase[id] = "working"
    /\ (Scenario # "tickets" \/ ~pauseTapped)
    /\ LET shouldHold == pauseTapped /\ id \notin (resumeRequested \cup pausedByHand)
           holdInBulk == shouldHold /\ Design # "stale"
           holdByHand == id \in pausedByHand /\ Design # "auto-resume"
       IN /\ phase' = [phase EXCEPT ![id] = IF holdInBulk \/ holdByHand THEN "paused" ELSE "running"]
          /\ owed' = IF shouldHold THEN owed \cup {id} ELSE owed \ {id}
          /\ saved' = IF holdInBulk THEN saved \cup {id} ELSE saved \ {id}
    /\ resumeRequested' = resumeRequested \ {id}
    /\ UNCHANGED <<pauseTapped, readBeforeSave, pausedByHand>>

YouPauseOne(id) ==
    /\ Scenario = "manual" /\ phase[id] = "working" /\ id \notin pausedByHand
    /\ pausedByHand' = pausedByHand \cup {id}
    /\ owed' = owed \ {id}
    /\ saved' = saved \ {id}
    /\ resumeRequested' = resumeRequested \ {id}
    /\ UNCHANGED <<phase, pauseTapped, readBeforeSave>>

YouResumeOne(id) ==
    /\ Scenario = "manual" /\ id \in pausedByHand
    /\ phase' = [phase EXCEPT ![id] = "running"]
    /\ pausedByHand' = pausedByHand \ {id}
    /\ UNCHANGED <<pauseTapped, owed, saved, readBeforeSave, resumeRequested>>

YouResumeAll ==
    /\ saved # {}
    /\ LET started == {id \in saved : phase[id] = "paused"}
       IN /\ phase' = [id \in Ids |-> IF id \in started THEN "running" ELSE phase[id]]
          /\ owed' = owed \ started
          /\ saved' = saved \ started
    /\ resumeRequested' = resumeRequested \cup {id \in saved : phase[id] = "working"}
    /\ UNCHANGED <<pauseTapped, readBeforeSave, pausedByHand>>

ResumeFails(id) ==
    /\ id \in saved
    /\ \/ Scenario = "failed-resume" /\ phase[id] = "paused"
       \/ id \in resumeRequested /\ phase[id] = "working"
    /\ phase' = [phase EXCEPT ![id] = "paused"]
    /\ resumeRequested' = resumeRequested \ {id}
    /\ saved' = IF Design = "forget-failed" THEN saved \ {id} ELSE saved
    /\ UNCHANGED <<pauseTapped, owed, readBeforeSave, pausedByHand>>

Next ==
    \/ YouPauseAll
    \/ YouResumeAll
    \/ \E id \in Ids : MaglevBegins(id) \/ TicketGetsItsMark(id) \/ TicketReleasesPaused(id)
                      \/ WorkFinishes(id) \/ YouPauseOne(id) \/ YouResumeOne(id) \/ ResumeFails(id)

Spec == Init /\ [][Next]_vars

PauseSurvivesCompletion == \A id \in owed : phase[id] # "running"
ResumeAllKeepsEveryMember == owed \subseteq saved
ManualPauseSurvives == \A id \in pausedByHand : phase[id] # "running"
====
