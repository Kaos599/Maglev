-------------------------- MODULE FilterRefusal --------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES event, phase, captured, generation, implicit, returned, latest, shown
vars == <<event, phase, captured, generation, implicit, returned, latest, shown>>

\* One queued refusal, a possible replacement request and a history return.
\* Each visit uses the same address to make URL equality insufficient.
Init == /\ event \in {"stay", "reload", "form", "back", "stop", "replace", "forward", "wrongPage", "otherForm", "oldProgress"}
        /\ phase = "io" /\ captured = 0 /\ generation = 0
        /\ implicit = FALSE /\ latest = TRUE /\ returned = FALSE /\ shown = FALSE
Queue == /\ phase = "io" /\ phase' = "queued"
         /\ generation' = IF event \in {"reload", "form", "otherForm", "stop"} THEN 1 ELSE 0
         /\ captured' = IF Design = "split" /\ event = "reload" THEN 1 ELSE generation
         /\ implicit' = (event \in {"form", "otherForm"}) /\ returned' = (event \in {"back", "forward"})
         /\ UNCHANGED <<event, latest, shown>>
Advance == /\ phase = "queued" /\ phase' = "ready"
           /\ latest' = (event # "replace" /\ (event # "otherForm" \/ Design # "oneForm"))
           /\ returned' = (returned /\ (event # "forward" \/ Design # "indexOnly"))
           /\ UNCHANGED <<event, generation, captured, implicit, shown>>
Deliver == /\ phase = "ready" /\ phase' = "published"
           /\ shown' = ((captured = generation \/ (implicit /\ Design # "dropForm"))
                        /\ (~returned \/ Design = "ignoreBack")
                        /\ (latest \/ Design = "sameTicket")
                        /\ (event # "wrongPage" \/ Design = "anyPost"))
           /\ UNCHANGED <<event, generation, captured, implicit, returned, latest>>
Progress == /\ phase = "published" /\ phase' = "done"
            /\ shown' = (shown /\ (event # "oldProgress" \/ Design # "clearOnProgress"))
            /\ UNCHANGED <<event, generation, captured, implicit, returned, latest>>
Next == Progress \/ Advance \/ Queue \/ Deliver \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Queue) /\ WF_vars(Advance) /\ WF_vars(Deliver) /\ WF_vars(Progress)
CurrentOnly == shown => event \in {"stay", "form", "otherForm", "oldProgress"}
RefusalVisible == phase = "done" /\ event \in {"stay", "form", "otherForm", "oldProgress"} => shown
Settled == <>(phase = "done")
==========================================================================
