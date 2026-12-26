---- MODULE CredentialPair ----
CONSTANT Design
VARIABLES stage, disk, cache, live
vars == <<stage, disk, cache, live>>
\* A pair holds the generation of the sealed key and its display metadata.
Old == <<"B","B">>
New == <<"A","A">>
Init == /\ stage = "admitted" /\ disk = Old /\ cache = Old /\ live = "B"
Write ==
  /\ stage = "admitted"
  /\ stage' = "writing" /\ cache' = New
  /\ disk' = IF Design = "split" THEN <<"A","B">> ELSE disk
  /\ live' = IF Design = "unacknowledged" THEN "A" ELSE live
Persist ==
  /\ stage = "writing" /\ stage' = "durable"
  /\ disk' = New /\ UNCHANGED <<cache,live>>
Ack ==
  /\ stage = "durable" /\ stage' = "saved"
  /\ UNCHANGED <<disk,cache,live>>
Fail ==
  /\ stage \in {"writing","durable"} /\ stage' = "rollback"
  /\ cache' = IF Design = "leak" THEN cache ELSE Old
  /\ UNCHANGED <<disk,live>>
Rollback ==
  /\ stage = "rollback"
  /\ stage' = "rejected" /\ disk' \in {Old,disk}
  /\ UNCHANGED <<cache,live>>
Publish ==
  /\ stage = "saved" /\ stage' = "published" /\ live' = "A"
  /\ UNCHANGED <<disk,cache>>
Restart ==
  /\ stage # "restarted" /\ stage' = "restarted"
  /\ cache' = disk
  /\ live' = IF Design = "mixedRestart" /\ stage = "durable" THEN "B" ELSE disk[1]
  /\ UNCHANGED disk
Next == Write \/ Persist \/ Ack \/ Fail \/ Rollback \/ Publish \/ Restart
Spec == Init /\ [][Next \/ UNCHANGED vars]_vars /\ WF_vars(Next)
Coherent == /\ disk[1] = disk[2]
            /\ (live = "A" => disk = New)
            /\ (stage \in {"rollback","rejected"} => cache = Old /\ live = "B")
            /\ (stage \in {"published","restarted"} => cache = disk /\ live = disk[1])
====
