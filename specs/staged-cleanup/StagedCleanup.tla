--------------------------- MODULE StagedCleanup ---------------------------
EXTENDS Naturals
CONSTANTS Race, Design
\* One staging path can be reused by a later admission. A poll and a resume
\* preflight are observations, not authority to delete or start.
VARIABLES generation, live, running, removed, seed, resume, validPoll,
          badReuse, badResume, other
vars == <<generation, live, running, removed, seed, resume, validPoll,
          badReuse, badResume, other>>
Reuse == Race \in {"reuse", "both"}
Resume == Race \in {"resume", "both"}
Safe == Design = "safe"
Init == /\ generation = 1 /\ live = TRUE /\ running = FALSE
        /\ removed = "none" /\ seed = "none" /\ resume = "none"
        /\ validPoll = FALSE /\ badReuse = FALSE /\ badResume = FALSE
        /\ other = FALSE

Remove ==
    /\ Reuse /\ live /\ generation = 1
    /\ (~Safe \/ seed \notin {"reserved", "touched"})
    /\ live' = FALSE /\ running' = FALSE /\ removed' = "queued"
    /\ seed' = IF seed = "polled" THEN "cancelled" ELSE seed
    /\ resume' = IF Safe /\ resume = "checked" THEN "cancelled" ELSE resume
    /\ validPoll' = FALSE
    /\ UNCHANGED <<generation, badReuse, badResume, other>>

ReAdd ==
    /\ Reuse /\ ~live /\ generation = 1
    /\ (~Safe \/ removed \notin {"reserved", "touched"})
    /\ generation' = 2 /\ live' = TRUE /\ running' = FALSE
    /\ removed' = IF Safe /\ removed = "queued" THEN "cancelled" ELSE removed
    /\ UNCHANGED <<seed, resume, validPoll, badReuse, badResume, other>>

ReserveRemoved ==
    /\ removed = "queued"
    /\ (~Safe \/ (~live /\ generation = 1))
    /\ removed' = "reserved"
    /\ UNCHANGED <<generation, live, running, seed, resume, validPoll,
                   badReuse, badResume, other>>

\* A worker may touch files before reporting success or failure.
TouchRemoved ==
    /\ removed = "reserved"
    /\ removed' = "touched"
    /\ badReuse' = (badReuse \/ live \/ generation # 1)
    /\ UNCHANGED <<generation, live, running, seed, resume, validPoll, badResume, other>>

FinishRemoved ==
    /\ removed \in {"reserved", "touched"}
    /\ removed' \in {"done", "failed", "cancelled"}
    /\ UNCHANGED <<generation, live, running, seed, resume, validPoll,
                   badReuse, badResume, other>>

\* The reservation lasts through the actual worker, including after a touch.
PollSeed ==
    /\ Resume /\ live /\ ~running /\ seed = "none"
    /\ seed' = "polled" /\ validPoll' = TRUE
    /\ UNCHANGED <<generation, live, running, removed, resume, badReuse, badResume, other>>

CheckResume ==
    /\ Resume /\ live /\ ~running /\ resume = "none"
    /\ (~Safe \/ seed \notin {"reserved", "touched"})
    /\ resume' = "checked"
    /\ UNCHANGED <<generation, live, running, removed, seed, validPoll, badReuse, badResume, other>>

ReserveSeed ==
    /\ seed = "polled"
    /\ (~Safe \/ (validPoll /\ live /\ ~running))
    /\ seed' = "reserved"
    /\ UNCHANGED <<generation, live, running, removed, resume, validPoll, badReuse, badResume, other>>

StartResume ==
    /\ resume = "checked" /\ live
    /\ (~Safe \/ seed \notin {"reserved", "touched"})
    /\ resume' = "started" /\ running' = TRUE
    /\ validPoll' = FALSE
    /\ seed' = IF Safe /\ seed = "polled" THEN "cancelled" ELSE seed
    /\ badResume' = (badResume \/ seed \in {"reserved", "touched"})
    /\ UNCHANGED <<generation, live, removed, badReuse, other>>

TouchSeed ==
    /\ seed = "reserved" /\ seed' = "touched"
    /\ badResume' = (badResume \/ running \/ ~live)
    /\ UNCHANGED <<generation, live, running, removed, resume, validPoll, badReuse, other>>

FinishSeed ==
    /\ seed \in {"reserved", "touched"}
    /\ seed' \in {"done", "failed", "cancelled"} /\ validPoll' = FALSE
    /\ UNCHANGED <<generation, live, running, removed, resume, badReuse, badResume, other>>

\* Another transfer has its own fence and can make progress during cleanup.
OtherTransfer ==
    /\ ~other /\ other' = TRUE
    /\ UNCHANGED <<generation, live, running, removed, seed, resume, validPoll,
                   badReuse, badResume>>
Next == Remove \/ ReAdd \/ ReserveRemoved \/ TouchRemoved \/ FinishRemoved
        \/ PollSeed \/ CheckResume \/ ReserveSeed \/ StartResume \/ TouchSeed
        \/ FinishSeed \/ OtherTransfer \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(OtherTransfer)
NoOldCleanup == ~badReuse
NoResumeOverlap == ~badResume
NoReAddWhileCleaning == generation = 2 => removed \notin {"reserved", "touched"}
NoStartWhileCleaning == running => seed \notin {"reserved", "touched"}
UnrelatedProgress == <>other
=============================================================================
