----------------------- MODULE PostAdmission -----------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES firstPicture, prior, stage, queued, first, later
vars == <<firstPicture, prior, stage, queued, first, later>>
Init == /\ firstPicture \in BOOLEAN
        /\ prior \in {"same","moved","replaced","unmarked","otherPost","failed","liveJob","sound","options"}
        /\ stage = "read" /\ queued = {} /\ first = "none" /\ later = "none"
Choose == /\ stage = "read" /\ stage' = "queue"
          /\ queued' = IF Design = "gate" /\ ~firstPicture THEN {2} ELSE {1,2,3}
          /\ UNCHANGED <<first,later,firstPicture,prior>>
ReadFirst == /\ stage = "queue" /\ stage' = "later"
             /\ first' = IF firstPicture THEN "video" ELSE IF Design = "sound" THEN "audio" ELSE "failed"
             /\ UNCHANGED <<queued,later,firstPicture,prior>>
\* "options" is this video saved alone from Download options.
Existing == prior \in {"same","moved"} \/ (prior = "options" /\ Design # "unmarkedScreen")
Claim == /\ stage = "later" /\ stage' = "done"
         /\ later' = IF (IF Design = "slot" THEN prior \in {"same","replaced","unmarked","liveJob"} ELSE Existing)
                     THEN "duplicate" ELSE "admit"
         /\ UNCHANGED <<queued,first,firstPicture,prior>>
Cancel == /\ stage \in {"read","queue","later"} /\ stage' = "cancelled"
          /\ UNCHANGED <<queued,first,later,firstPicture,prior>>
Terminal == stage \in {"done","cancelled"}
Next == Choose \/ ReadFirst \/ Claim \/ Cancel \/ (Terminal /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
AllPositions == stage = "queue" => queued = {1,2,3}
PictureOnly == stage = "later" => first = (IF firstPicture THEN "video" ELSE "failed")
SameMedia == stage = "done" => (later = "duplicate") = (prior \in {"same","moved","options"})
Settles == <>Terminal
=====================================================================
