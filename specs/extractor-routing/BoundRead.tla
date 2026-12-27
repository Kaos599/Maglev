-------------------------- MODULE BoundRead --------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES generation, matched, matchedUrl, verdict, privacy, phase, path, startedGeneration, startedPrivacy
vars == <<generation, matched, matchedUrl, verdict, privacy, phase, path, startedGeneration, startedPrivacy>>

Init == /\ generation = 1 /\ matched = 0 /\ matchedUrl = "none"
        /\ verdict \in {"specific", "unknown"} /\ privacy \in {"regular", "private", "unknown"}
        /\ phase = "input" /\ path = "none" /\ startedGeneration = 0 /\ startedPrivacy = "none"
Match == /\ phase = "input" /\ matched' = generation /\ matchedUrl' = "a" /\ phase' = "matched"
         /\ UNCHANGED <<generation, verdict, privacy, path, startedGeneration, startedPrivacy>>
Swap == /\ phase # "reading" /\ generation < 3 /\ generation' = generation + 1
        /\ UNCHANGED <<matched, matchedUrl, verdict, privacy, phase, path, startedGeneration, startedPrivacy>>
Privacy == /\ phase # "reading" /\ privacy' \in {"regular", "private", "unknown"}
           /\ UNCHANGED <<generation, matched, matchedUrl, verdict, phase, path, startedGeneration, startedPrivacy>>
Start == /\ phase = "matched" /\ (matched = generation \/ Design = "stale")
         /\ (privacy = "regular" \/ Design = "privacy") /\ (verdict = "specific" \/ Design = "unknown") /\ matchedUrl = "a"
         /\ path' = IF Design = "cache" THEN "cache" ELSE IF Design = "join" THEN "join" ELSE "fresh"
         /\ phase' = "reading" /\ startedGeneration' = generation /\ startedPrivacy' = privacy
         /\ UNCHANGED <<generation, matched, matchedUrl, verdict, privacy>>
Finish == /\ phase = "reading" /\ phase' = "done"
          /\ UNCHANGED <<generation, matched, matchedUrl, verdict, privacy, path, startedGeneration, startedPrivacy>>
Next == Match \/ Swap \/ Privacy \/ Start \/ Finish \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
Bound == path # "none" => startedGeneration = matched /\ startedPrivacy = "regular" /\ verdict = "specific" /\ path = "fresh"
=============================================================================
