--------------------------- MODULE StagedResume ---------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, phone, card, held, pending, service, killed, layout
vars == <<phase, phone, card, held, pending, service, killed, layout>>
sizes == <<phone,card,held,layout>>
Init == /\ phase = "paused" /\ held \in {0,49}
        /\ phone \in {1,3,51,52} /\ card \in {3,50,51,52,53}
        /\ layout \in {"separate","siblings","shared","pendingCard","pendingShared"}
        /\ (layout \in {"shared","pendingShared"} => phone = card)
        /\ pending = {} /\ service = FALSE /\ killed = FALSE
Resume == /\ phase = "paused"
          /\ LET need == 50 - held
                 copy == IF Design = "remaining" THEN need ELSE 50
                 extra == IF (layout = "siblings" /\ Design # "folder") \/
                             (layout \in {"pendingCard","pendingShared"} /\ Design # "dropDebt")
                          THEN 2 ELSE 0
                 local == IF layout \in {"shared","pendingShared"} /\ Design # "double" THEN need + copy + extra ELSE need
                 fits == phone >= local + 1 /\ card >= copy + extra + 1
             IN /\ phase' = IF fits THEN "copy" ELSE "held"
                /\ service' = fits
          /\ UNCHANGED <<sizes,pending,killed>>
Revoke == /\ phase = "copy" /\ phase' = "revoked" /\ service' = (Design = "spin")
          /\ UNCHANGED <<sizes,pending,killed>>
Grant == /\ phase = "revoked"
         /\ \E route \in {"settingsA","pickerA","settingsB","clear"} :
              /\ phase' = CASE route = "settingsA" /\ Design = "miss" -> "stranded"
                              [] route \in {"settingsB","clear"} -> "revoked"
                              [] OTHER -> "copy"
              /\ service' = (phase' = "copy")
         /\ UNCHANGED <<sizes,pending,killed>>
Publish == /\ phase = "copy" /\ phase' = "published" /\ pending' = {"A"}
           /\ UNCHANGED <<sizes,service,killed>>
Submit == /\ phase = "published" /\ phase' = "queued" /\ pending' = IF Design = "early" THEN {} ELSE pending
          /\ UNCHANGED <<sizes,service,killed>>
QueueB == /\ phase = "queued" /\ phase' = "pair"
          /\ pending' = pending \cup {"B"}
          /\ UNCHANGED <<sizes,service,killed>>
CancelB == /\ phase = "pair" /\ phase' = "onlyA"
           /\ pending' = IF Design = "cancelBoth" THEN {} ELSE pending \ {"B"}
           /\ UNCHANGED <<sizes,service,killed>>
PostFirst == /\ phase = "pair"
             /\ phase' = IF Design = "merge" THEN "onlyA" ELSE "onlyB"
             /\ pending' = IF Design = "merge" THEN {} ELSE pending \ {"A"}
             /\ UNCHANGED <<sizes,service,killed>>
Kill == /\ phase \in {"queued","pair","onlyA","onlyB"} /\ ~killed /\ killed' = TRUE
        /\ phase' = IF pending = {} THEN "lost" ELSE IF phase = "queued" THEN "published" ELSE phase
        /\ UNCHANGED <<sizes,pending,service>>
Settle == /\ phase \in {"queued","onlyA","onlyB"} /\ phase' \in {"posted","suppressed"}
          /\ pending' = {} /\ service' = FALSE /\ UNCHANGED <<sizes,killed>>
Terminal == phase \in {"held","posted","suppressed","lost","stranded"}
Next == CancelB \/ QueueB \/ PostFirst \/ Resume \/ Revoke \/ Grant \/ Publish \/ Submit \/ Kill \/ Settle \/ (Terminal /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Resume) /\ SF_vars(Publish) /\ WF_vars(Submit) /\ WF_vars(Settle) /\ WF_vars(PostFirst)
Volumes == phase = "copy" => (phone >= (IF layout \in {"shared","pendingShared"} THEN 101 - held + (IF layout = "pendingShared" THEN 2 ELSE 0) ELSE 51 - held) /\ card >= (IF layout \in {"siblings","pendingCard"} THEN 53 ELSE 51))
Recovered == phase # "stranded"
NoSpin == phase = "revoked" => ~service
Durable == /\ phase # "lost"
           /\ (phase \in {"published","queued","pair","onlyA"} => "A" \in pending)
           /\ (phase \in {"pair","onlyB"} => "B" \in pending)
Settles == <>(Terminal \/ phase = "revoked")
=============================================================================
