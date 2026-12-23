---- MODULE Delivery ----
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, written, saved, durable, direct, tracked, destination, sample, free
vars == <<phase,written,saved,durable,direct,tracked,destination,sample,free>>
Init == /\ destination = TRUE /\ sample = 0 /\ free = 10
         /\ phase = "pick" /\ written = 0 /\ saved = "old" /\ tracked = TRUE
        /\ durable \in BOOLEAN /\ direct \in BOOLEAN
Pick == /\ phase = "pick"
        /\ saved' = IF direct \/ durable \/ Design = "temporary" THEN "new" ELSE "old"
        /\ phase' = IF saved' = "old" THEN "refused" ELSE IF direct THEN "done" ELSE "pending"
        /\ UNCHANGED <<durable,direct,written,tracked,destination,sample,free>>
Write == /\ phase = "pending" /\ destination /\ written = 0 /\ written' = 6
         /\ UNCHANGED <<phase,saved,durable,direct,tracked,destination,sample,free>>
Fail == /\ phase = "pending" /\ phase' = "failed" /\ written' = 0
        /\ UNCHANGED <<saved,durable,direct,tracked,destination,sample,free>>
Retry == /\ phase = "failed" /\ destination /\ phase' = "pending"
         /\ UNCHANGED <<written,saved,durable,direct,tracked,destination,sample,free>>
Publish == /\ phase = "pending" /\ destination /\ written = 6 /\ phase' = "done" /\ written' = 8
           /\ UNCHANGED <<saved,durable,direct,tracked,destination,sample,free>>
Unsettled == phase \in {"pending","failed"}
Clear == /\ tracked /\ (phase = "done" \/ (Unsettled /\ Design = "clear"))
         /\ tracked' = FALSE /\ UNCHANGED <<phase,written,saved,durable,direct,destination,sample,free>>
Lose == /\ Unsettled /\ destination /\ destination' = FALSE
        /\ phase' = "failed" /\ written' = 0
        /\ UNCHANGED <<saved,durable,direct,tracked,sample,free>>
Restore == /\ ~destination /\ destination' = TRUE
           /\ UNCHANGED <<phase,written,saved,durable,direct,tracked,sample,free>>
Measure == /\ Unsettled /\ sample' = written /\ free' \in {10,10 - written}
           /\ UNCHANGED <<phase,written,saved,durable,direct,tracked,destination>>
Next == Lose \/ Restore \/ Measure \/ Pick \/ Write \/ Fail \/ Retry \/ Publish \/ Clear \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Pick) /\ WF_vars(Restore) /\ SF_vars(Retry) /\ SF_vars(Write) /\ SF_vars(Publish)
Credit == IF Design = "stale" \/ written < sample THEN written ELSE sample
Debt == IF Design = "full" THEN 8 ELSE 8 - Credit
Fits == Unsettled => ((Debt + 4 <= free) = (written = 6 /\ sample = 6 /\ free = 10))
Kept == Unsettled => tracked
Durable == phase # "pick" => ((saved = "new") = (direct \/ durable))
Announced == IF (Design = "done" /\ Unsettled) \/ (Design = "lost" /\ ~destination) THEN "done" ELSE phase
Truthful == Unsettled => Announced # "done"
Settles == <>(phase \in {"done","refused"})
====
