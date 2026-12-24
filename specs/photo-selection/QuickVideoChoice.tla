---- MODULE QuickVideoChoice ----
EXTENDS Naturals, FiniteSets
CONSTANT Design
VARIABLES phase, choice, picked, videoOnly, queued, savedItems, items, audio
vars == <<phase, choice, picked, videoOnly, queued, savedItems, items, audio>>

Photos == {2, 3, 4, 5, 6}
Post == {1} \cup Photos
Choices == {"video", "all", "photo", "audio", "legacy"}

Init ==
    /\ choice \in Choices
    /\ phase \in (IF choice = "video" THEN {"card", "reading"} ELSE {"card"})
    /\ picked \in SUBSET Post
    /\ queued \in BOOLEAN
    /\ videoOnly = FALSE
    /\ savedItems = {} /\ items = {} /\ audio = FALSE

TapSelectedVideo ==
    /\ phase = "reading"
    /\ phase' = IF Design = "ignoreChecked" THEN "ignored" ELSE "selected"
    /\ UNCHANGED <<choice, picked, videoOnly, queued, savedItems, items, audio>>

Save ==
    /\ phase \in {"card", "selected", "ignored"}
    /\ (choice = "all" => picked # {})
    /\ (choice = "photo" => picked \cap Photos # {})
    /\ phase' = "saved"
    /\ videoOnly' = (choice = "video" /\ phase # "ignored" /\ Design # "qualityOnly")
    /\ savedItems' = CASE choice = "all" -> picked
                        [] choice = "photo" -> picked \cap Photos
                        [] OTHER -> {}
    /\ UNCHANGED <<choice, picked, queued, items, audio>>

Restart ==
    /\ phase = "saved"
    /\ phase' = "reloaded"
    /\ videoOnly' = (videoOnly /\ Design # "forgetVideo")
    /\ UNCHANGED <<choice, picked, queued, savedItems, items, audio>>

JobFails ==
    /\ phase \in {"saved", "reloaded"} /\ phase' = "failed"
    /\ UNCHANGED <<choice, picked, videoOnly, queued, savedItems, items, audio>>

Retry ==
    /\ phase = "failed" /\ phase' = "reloaded"
    /\ UNCHANGED <<choice, picked, videoOnly, queued, savedItems, items, audio>>

Add ==
    /\ phase \in {"saved", "reloaded"}
    /\ phase' = IF queued THEN "paused" ELSE "added"
    /\ items' = CASE choice \in {"all", "photo"} -> savedItems
                    [] choice = "audio" \/ videoOnly -> {1}
                    [] OTHER -> Post
    /\ audio' = (choice = "audio")
    /\ UNCHANGED <<choice, picked, videoOnly, queued, savedItems>>

Resume ==
    /\ phase = "paused" /\ phase' = "added"
    /\ UNCHANGED <<choice, picked, videoOnly, queued, savedItems, items, audio>>

Next == TapSelectedVideo \/ Save \/ Restart \/ JobFails \/ Retry \/ Add \/ Resume
Spec == Init /\ [][Next]_vars

ExactChoice == phase \in {"paused", "added"} =>
    CASE choice = "video" -> (items = {1} /\ ~audio)
      [] choice = "audio" -> (items = {1} /\ audio)
      [] choice = "all" -> (items = picked /\ ~audio)
      [] choice = "photo" -> (items = picked \cap Photos /\ ~audio)
      [] OTHER -> (items = Post /\ ~audio)
====
