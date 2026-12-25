---- MODULE MoreFiles ----
CONSTANT Design
VARIABLES phase, chosen, started, held, keep, account, remote, copied
vars == <<phase,chosen,started,held,keep,account,remote,copied>>
Files == {1,2,3}
Init == /\ phase \in {"done","downloading"}
        /\ chosen = {1} /\ started = {1} /\ held = IF phase = "done" THEN {1} ELSE {}
        /\ keep \in BOOLEAN /\ account \in {"unknown","same","other"}
        /\ remote = TRUE /\ copied = {}
Choose == /\ phase \in {"done","downloading"} /\ keep /\ account = "same"
          /\ \E picks \in SUBSET (Files \ chosen) :
              /\ picks # {} /\ chosen' = IF Design = "replace" THEN picks ELSE chosen \cup picks
          /\ phase' = "ready" /\ UNCHANGED <<started,held,keep,account,remote,copied>>
Link == /\ phase = "ready" /\ account = "same"
        /\ \E i \in chosen \ started :
            /\ started' = started \cup {i}
            /\ phase' = IF started' = chosen THEN "downloading" ELSE "ready"
        /\ UNCHANGED <<held,chosen,keep,account,remote,copied>>
Finish == /\ phase = "downloading" /\ phase' = "done" /\ held' = started
          /\ remote' = IF chosen # {1} /\ ~keep /\ Design = "delete" THEN FALSE ELSE remote
          /\ UNCHANGED <<started,chosen,keep,account,copied>>
Stop == /\ phase \in {"ready","downloading","signedOut","limit"} /\ phase' = "cancelled"
        /\ started' = IF Design = "discard" THEN {} ELSE held
        /\ UNCHANGED <<chosen,held,keep,account,remote,copied>>
Pause == /\ phase = "ready" /\ phase' \in {"gone","signedOut","limit"}
         /\ UNCHANGED <<started,chosen,held,keep,account,remote,copied>>
Restart == /\ phase \in {"downloading","ready","done"} /\ account' = "unknown"
           /\ phase' = IF phase = "downloading" THEN "ready" ELSE phase
           /\ UNCHANGED <<started,chosen,held,keep,remote,copied>>
Resume == /\ phase = "ready" /\ started = chosen /\ phase' = "downloading"
          /\ UNCHANGED <<started,chosen,held,keep,account,remote,copied>>
Retry == /\ phase \in {"signedOut","limit"} /\ account = "same" /\ phase' = "ready"
         /\ UNCHANGED <<started,chosen,held,keep,account,remote,copied>>
Change == /\ account' \in {"unknown","same","other"} /\ keep' \in BOOLEAN
          /\ UNCHANGED <<phase,started,chosen,held,remote,copied>>
Copy == /\ \E f \in held \ copied : copied' = copied \cup {f}
        /\ UNCHANGED <<phase,started,chosen,held,account,keep,remote>>
Next == Retry \/ Choose \/ Link \/ Finish \/ Stop \/ Restart \/ Resume \/ Pause \/ Change \/ Copy \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Link \/ Pause \/ Resume)
Preserve == copied \subseteq held /\ held \subseteq started /\ started \subseteq chosen
KeepCopy == remote
Complete == (phase = "done" => held = chosen) /\ (phase = "cancelled" => started = held)
OnlyNew == [][(started' \ started # {} => account = "same" /\ Link)
              /\ (chosen' # chosen => keep /\ account = "same")]_vars
Settles == phase = "ready" ~> phase # "ready"
====
