------------------------ MODULE SplitHandoff ------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES attached, worker, change, waiting, accepted
vars == <<attached, worker, change, waiting, accepted>>

\* The primary has accepted a delay, possibly before the coordinator sees it.
Init == /\ accepted \in {"primary","checkingPage","alone"}
        /\ attached = TRUE /\ worker = TRUE /\ change = "none" /\ waiting = FALSE
Stop == /\ change = "none"
        /\ change' \in {"pause","network"}
        /\ attached' = (change' = "pause" \/ Design = "retain") /\ UNCHANGED <<worker,waiting>>
SwitchWhilePaused ==
    /\ change = "pause" /\ ~waiting /\ change' = "network"
    /\ attached' = (Design \in {"activeOnly", "retain"}) /\ UNCHANGED <<worker,waiting>>
Finish == /\ worker /\ worker' = FALSE
          /\ attached' = ((attached \/ Design = "reinstall")
                            /\ ~(accepted = "alone" /\ Design = "forgetAlone")
                            /\ ~(accepted = "checkingPage" /\ Design = "readFirst")) /\ UNCHANGED <<change,waiting>>
Resume == /\ change # "none" /\ ~worker /\ ~waiting
          /\ waiting' = TRUE /\ UNCHANGED <<change, worker, attached>>
Done == /\ waiting /\ UNCHANGED vars
Spec == Init /\ [][(Stop \/ SwitchWhilePaused \/ Finish \/ Resume \/ Done) /\ UNCHANGED accepted]_vars
PauseKeepsDelay == waiting /\ change = "pause" => attached
\* A replacement waiting for the same source has no open connection.
Active == IF waiting /\ attached /\ Design # "phantom" THEN 0 ELSE 1
ReportsWait == waiting /\ change = "pause" => Active = 0
NetworkReleases == waiting /\ change = "network" => ~attached
=====================================================================
