---- MODULE QuickVideoQueueReceipt ----
EXTENDS FiniteSets
CONSTANT Design
VARIABLES job, queues, recovery
vars == <<job, queues, recovery>>

(* The same-page Video transfer and unrelated queue are present throughout. *)
Init == /\ job = "adding" /\ queues = {"unrelated"} /\ recovery = FALSE

Publish ==
    /\ job = "adding" /\ ~recovery
    /\ IF Design = "twoRecords"
       THEN /\ queues' = IF "child" \in queues THEN queues \cup {"second"} ELSE queues \cup {"child"}
            /\ job' = job
       ELSE /\ queues' = queues \cup {"child"} /\ job' = "queue"
    /\ UNCHANGED recovery

Restart ==
    /\ recovery' = (job = "adding")
    /\ UNCHANGED <<job, queues>>

Recover ==
    /\ recovery /\ job = "adding" /\ recovery' = FALSE
    /\ job' = IF Design = "guessByPage" THEN "lost" ELSE "adding"
    /\ UNCHANGED queues

Cancel ==
    /\ job \in {"adding", "queue"} /\ job' = "cancelled"
    /\ queues' = IF job = "queue" THEN queues \ {"child"} ELSE queues
    /\ recovery' = FALSE

Next == Publish \/ Restart \/ Recover \/ Cancel
Spec == Init /\ [][Next]_vars
OwnsOneReceipt ==
    /\ queues \in {{"unrelated"}, {"unrelated", "child"}}
    /\ ("child" \in queues) = (job = "queue")
    /\ job # "lost"
====
