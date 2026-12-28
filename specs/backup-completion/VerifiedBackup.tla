---------------------------- MODULE VerifiedBackup ---------------------------
CONSTANT Broken
VARIABLES kind, phase, bytes, rows, credit, local, consent, generation, late
vars == <<kind, phase, bytes, rows, credit, local, consent, generation, late>>
Checks == {"emptySettings", "missingSnapshot", "malformedWatch", "unknownSearch", "unknownLink", "duplicateLink", "ambiguousVideo", "badSnapshotUrl", "badFileSelection", "badSettings", "badSettingRange", "malformedSavedFolders"}
Cases == Checks \cup {"short", "ignoredBookmark", "staleHistory", "missingSettingsFields", "missingSortFields", "complete"}
Init == /\ kind \in Cases /\ phase = "check" /\ bytes = "none"
        /\ rows = "none" /\ credit = FALSE /\ local = "original"
        /\ consent = (kind = "staleHistory") /\ generation = FALSE /\ late = FALSE
Check == /\ phase = "check"
         /\ phase' = IF kind \in Checks /\ Broken # kind THEN "stop" ELSE "work"
         /\ UNCHANGED <<kind, bytes, rows, credit, local, consent, generation, late>>
WriteFile == /\ phase = "work" /\ kind \in {"short", "complete"}
             /\ phase' = "verify" /\ bytes' = IF kind = "short" THEN "partial" ELSE "full"
             /\ UNCHANGED <<kind, rows, credit, local, consent, generation, late>>
CommitStorage == /\ phase = "work" /\ kind \in Checks \cup {"ignoredBookmark", "missingSettingsFields", "missingSortFields"}
                 /\ phase' = "verify" /\ rows' = IF kind = "ignoredBookmark" THEN "partial" ELSE "full"
                 /\ UNCHANGED <<kind, bytes, credit, local, consent, generation, late>>
Verify == /\ phase = "verify"
          /\ LET ok == bytes = "full" \/ (rows = "full" /\ kind \notin Checks) \/ Broken = kind
             IN /\ phase' = IF ok THEN "done" ELSE "stop"
                /\ credit' = ok
                /\ local' = IF ok /\ (kind \in {"emptySettings", "ignoredBookmark", "unknownSearch", "badSettings", "badSettingRange", "malformedSavedFolders"}
                                  \/ (kind \in {"missingSettingsFields", "missingSortFields"} /\ Broken = kind))
                            THEN "changed" ELSE local
          /\ rows' = IF rows = "partial" /\ Broken # kind THEN "none" ELSE rows
          /\ UNCHANGED <<kind, bytes, consent, generation, late>>
OpenPicker == /\ phase = "work" /\ kind = "staleHistory"
              /\ phase' = "picker" /\ consent' = FALSE /\ generation' = TRUE
              /\ UNCHANGED <<kind, bytes, rows, credit, local, late>>
CancelPicker == /\ phase = "picker" /\ phase' = "stop"
                /\ UNCHANGED <<kind, bytes, rows, credit, local, consent, generation, late>>
OldToggle == /\ phase \in {"picker", "stop"} /\ generation /\ ~late
             /\ late' = TRUE /\ consent' = (Broken = "staleHistory")
             /\ UNCHANGED <<kind, phase, bytes, rows, credit, local, generation>>
Next == Check \/ WriteFile \/ CommitStorage \/ Verify \/ OpenPicker \/ CancelPicker \/ OldToggle \/ (phase \in {"stop", "done"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
HonestCompletion == credit => (bytes = "full" \/ (rows = "full" /\ kind \notin Checks))
KeepLocal == (kind # "complete") => local = "original"
FreshHistory == generation => ~consent
=============================================================================
