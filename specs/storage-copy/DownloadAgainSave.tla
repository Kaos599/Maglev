---------------------- MODULE DownloadAgainSave ----------------------
CONSTANT SplitSave
VARIABLES phase, token, row, news
vars == <<phase, token, row, news>>

Init == /\ phase = "missing"
        /\ token = "old" /\ row = "finished" /\ news = "old"

FirstSave ==
    /\ phase = "missing" /\ phase' = "saved"
    /\ token' = "new"
    /\ IF SplitSave
          THEN UNCHANGED <<row, news>>
          ELSE /\ row' \in {"paused", "resolving"} /\ news' = "new"

SecondSave ==
    /\ phase = "saved" /\ SplitSave /\ phase' = "savedAgain"
    /\ UNCHANGED token /\ row' \in {"paused", "resolving"} /\ news' = "new"

Restart ==
    /\ phase # "restored" /\ phase' = "restored"
    /\ UNCHANGED <<token, news>>
    /\ row' = IF row = "resolving" THEN "queued" ELSE row

Next == FirstSave \/ SecondSave \/ Restart
Spec == Init /\ [][Next]_vars
RestoresTogether == phase = "restored" =>
    IF token = "new" THEN row \in {"paused", "queued"} /\ news = "new"
                     ELSE row = "finished" /\ news = "old"
======================================================================
