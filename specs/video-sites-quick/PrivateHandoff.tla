--------------------------- MODULE PrivateHandoff ---------------------------
\* The Quick card's Try again with my account creates an explicit read. Only
\* its own holder (VideoSites), or the card's positive choice (VideoJobs),
\* can grant use of the answer. A legacy account bit could mean auto retry.
CONSTANT Design
VARIABLES hidden, source, sameLink, phase, mode, grant, history, recovery, external
vars == <<hidden, source, sameLink, phase, mode, grant, history, recovery, external>>

Init == /\ hidden \in BOOLEAN
        /\ source \in {"off", "auto", "signed", "legacy", "explicit", "savedExplicit"}
        /\ sameLink \in BOOLEAN
        /\ phase = "card"
        /\ mode = IF source \in {"off", "auto"} THEN source ELSE "account"
        /\ grant = FALSE
        /\ history = FALSE
        /\ recovery = "none"
        /\ external = FALSE

Retry == /\ phase = "card" /\ mode = "auto"
         /\ mode' = "account"
         /\ UNCHANGED <<hidden, source, sameLink, phase, grant, history, recovery, external>>

Asked == source \in {"explicit", "savedExplicit"}
Allowed == Asked /\ sameLink
Take == /\ phase = "card"
        /\ phase' = "read"
        /\ grant' = (hidden /\ CASE Design = "used" -> mode = "account"
                               [] Design = "drop" -> FALSE
                               [] Design = "wrongLink" -> Asked
                               [] OTHER -> Allowed)
        /\ mode' = IF hidden /\ ~grant' /\ Design # "reuse" THEN "off" ELSE mode
        /\ UNCHANGED <<hidden, source, sameLink, history, recovery, external>>

Finish == /\ phase = "read"
          /\ phase' = "answer"
          /\ history' = (~hidden \/ Design = "persist")
          /\ UNCHANGED <<hidden, source, sameLink, mode, grant, recovery, external>>

\* Options reloads an expired answer. Jobs check the explicit marker again after a restart.
Refresh == /\ phase = "answer" /\ hidden
           /\ phase' = "read"
           /\ mode' = IF grant THEN "account" ELSE "off"
           /\ UNCHANGED <<hidden, source, sameLink, grant, history, recovery, external>>

Recover == /\ phase \in {"read", "answer"}
           /\ phase' = "failed"
           /\ recovery' = IF hidden /\ Design # "browser" THEN "privateOptions" ELSE "browser"
           /\ UNCHANGED <<hidden, source, sameLink, mode, grant, history, external>>

\* Explicit permission for the video never authorizes a separate lyrics lookup.
Lyrics == /\ phase = "answer"
          /\ phase' = "lyrics"
          /\ external' = (~hidden \/ Design = "lookup")
          /\ mode' = IF hidden /\ Design # "captions" THEN "off" ELSE "auto"
          /\ UNCHANGED <<hidden, source, sameLink, grant, history, recovery>>

Spec == Init /\ [][Retry \/ Take \/ Finish \/ Refresh \/ Recover \/ Lyrics]_vars
Isolated == hidden /\ phase # "card" => /\ (~Allowed \/ phase = "lyrics" => mode = "off")
                                        /\ (grant => Allowed)
Preserved == hidden /\ Allowed /\ phase \in {"read", "answer"} => grant /\ mode = "account"
NoHistory == hidden => ~history
SafeRecovery == hidden => recovery # "browser"
NoLookup == hidden => ~external
Normal == ~hidden => /\ (phase = "failed" => recovery = "browser")
                     /\ (phase = "lyrics" => mode = "auto" /\ external)
                     /\ (phase = "answer" => history)
                     /\ (phase = "read" /\ source # "auto" => mode = IF source = "off" THEN "off" ELSE "account")
=============================================================================
