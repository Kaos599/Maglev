---------------------- MODULE StrictReadCategory ----------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES bookmarks, folders, phase, writes
vars == <<bookmarks, folders, phase, writes>>

Init == /\ bookmarks = {"localBookmark"} /\ folders = {"localFolder"}
        /\ phase = "ready" /\ writes = 0
ReadFirst == /\ phase = "ready" /\ phase' = "firstRead"
             /\ UNCHANGED <<bookmarks, folders, writes>>
ReadFails == /\ phase = "firstRead" /\ phase' = "failed"
             /\ folders' = IF Broken THEN folders \union {"incomingFolder"} ELSE folders
             /\ writes' = IF Broken THEN writes + 1 ELSE writes
             /\ UNCHANGED bookmarks
ReadSecond == /\ phase = "firstRead" /\ phase' = "preflighted"
              /\ UNCHANGED <<bookmarks, folders, writes>>
TransactionFails == /\ phase = "preflighted" /\ phase' = "failed"
                    /\ UNCHANGED <<bookmarks, folders, writes>>
Commit == /\ phase = "preflighted" /\ phase' = "done"
          /\ bookmarks' = bookmarks \union {"incomingBookmark"}
          /\ folders' = folders \union {"incomingFolder"}
          /\ writes' = writes + 2
Retry == /\ phase = "failed" /\ phase' = "ready" /\ writes' = 0
         /\ UNCHANGED <<bookmarks, folders>>
Next == ReadFirst \/ ReadFails \/ ReadSecond \/ TransactionFails \/ Commit \/ Retry \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
Responds == [](phase = "ready" => <>(phase \in {"done", "failed"}))
LocalSurvives == /\ "localBookmark" \in bookmarks /\ "localFolder" \in folders
FailureDoesNotWrite == phase = "failed" => writes = 0
=============================================================================
