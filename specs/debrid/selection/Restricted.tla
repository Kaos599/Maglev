---- MODULE Restricted ----
\* A finished TorBox job with a second file that was not picked. On the Free plan the service lets no app fetch a file,
\* and a restart forgets the plan Maglev knew. guess trusts what it remembers. gateFirst reads the plan before it looks
\* at which files are here.
CONSTANT Design
VARIABLES phase, chosen, started, held, plan, known
vars == <<phase,chosen,started,held,plan,known>>
Files == {1,2}
Plans == {"free","paid"}
Init == /\ phase = "done" /\ chosen = {1} /\ started = {1} /\ held = {1}
        /\ plan \in Plans /\ known \in {"unknown",plan}
\* Download more files. The plan is read again before the job is reopened.
Choose == /\ phase = "done" /\ chosen # Files
          /\ known' = IF Design = "guess" THEN known ELSE plan
          /\ IF known' = "free" THEN UNCHANGED <<phase,chosen>>
             ELSE phase' = "ready" /\ chosen' = Files
          /\ UNCHANGED <<started,held,plan>>
Advance == /\ phase = "ready"
           /\ IF Design # "gateFirst" /\ chosen \subseteq started
                THEN phase' = "downloading" /\ UNCHANGED started
              ELSE IF plan = "free"
                THEN phase' = "failed" /\ UNCHANGED started
              ELSE phase' = "downloading" /\ started' = chosen
           /\ UNCHANGED <<chosen,held,plan,known>>
Arrive == /\ \E f \in started \ held : held' = held \cup {f}
          /\ UNCHANGED <<phase,chosen,started,plan,known>>
Finish == /\ phase = "downloading" /\ held = chosen /\ phase' = "done"
          /\ UNCHANGED <<chosen,started,held,plan,known>>
\* A file that had not arrived may need a new link afterwards.
Restart == /\ phase' = IF phase = "downloading" THEN "ready" ELSE phase
           /\ known' = "unknown" /\ started' \in {started,held}
           /\ UNCHANGED <<chosen,held,plan>>
ChangePlan == /\ plan' \in Plans /\ UNCHANGED <<phase,chosen,started,held,known>>
Next == Choose \/ Advance \/ Arrive \/ Finish \/ Restart \/ ChangePlan
\* The file on its way arrives, and the app stays open long enough for one step.
Spec == Init /\ [][Next]_vars /\ WF_vars(Advance) /\ SF_vars(Finish)
KeepsDone == [][(phase = "done" /\ phase' # "done") => plan = "paid"]_vars
FailedMissing == phase = "failed" => ~(chosen \subseteq started)
AllHereEnds == held = chosen ~> phase = "done"
====
