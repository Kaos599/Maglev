---- MODULE BulkRemoval ----
EXTENDS Naturals

CONSTANTS Design, WaitTicks
VARIABLES host, worker, held, signalled, caller, ticks, ownerAnswer, ownerTicks, hadWorker
vars == <<host, worker, held, signalled, caller, ticks, ownerAnswer, ownerTicks, hadWorker>>

\* A removal has reserved a folder. It may share that reservation with its old copy worker.
Init ==
    /\ host = "cleaning" /\ worker \in BOOLEAN /\ held = TRUE /\ signalled = FALSE
    /\ caller = "waiting" /\ ticks = 0
    /\ ownerAnswer = "waiting" /\ ownerTicks = 0 /\ hadWorker = worker

FinishCleanup ==
    /\ host = "cleaning"
    /\ host' = "finished" /\ held' = worker
    /\ signalled' = (Design = "early")
    /\ UNCHANGED <<worker, caller, ticks, ownerAnswer, ownerTicks, hadWorker>>

CancelCleanup ==
    /\ host = "cleaning"
    /\ host' = "cancelled" /\ held' = FALSE
    /\ UNCHANGED <<worker, signalled, caller, ticks, ownerAnswer, ownerTicks, hadWorker>>

RefuseCleanup ==
    /\ host = "cleaning"
    /\ host' = "refused" /\ held' = worker
    /\ UNCHANGED <<worker, signalled, caller, ticks, ownerAnswer, ownerTicks, hadWorker>>

FinishWorker ==
    /\ worker
    /\ worker' = FALSE /\ held' = (host = "cleaning")
    /\ UNCHANGED <<host, signalled, caller, ticks, ownerAnswer, ownerTicks, hadWorker>>

\* Dispatching completion can lag behind removing the reservation.
SignalRelease ==
    /\ ~held /\ ~signalled
    /\ signalled' = TRUE
    /\ UNCHANGED <<host, worker, held, caller, ticks, ownerAnswer, ownerTicks, hadWorker>>

ObserveRelease ==
    /\ caller = "waiting" /\ signalled
    /\ caller' = "ready"
    /\ UNCHANGED <<host, worker, held, signalled, ticks, ownerAnswer, ownerTicks, hadWorker>>

\* The caller can give up waiting. Its timeout does not touch the reservation.
WaitOneTick ==
    /\ caller = "waiting" /\ ticks < WaitTicks
    /\ ticks' = ticks + 1
    /\ caller' = IF ticks' = WaitTicks THEN "timedOut" ELSE caller
    /\ UNCHANGED <<host, worker, held, signalled, ownerAnswer, ownerTicks, hadWorker>>

\* The next call still checks ownership, even if the earlier wait timed out or cancelled its cleanup.
TryNextRemoval ==
    /\ caller \in {"ready", "timedOut", "busy"}
    /\ caller' = IF (~held /\ ~worker) \/ (Design = "bypass" /\ caller = "timedOut")
                 THEN "next" ELSE "busy"
    /\ UNCHANGED <<host, worker, held, signalled, ticks, ownerAnswer, ownerTicks, hadWorker>>

\* The caller can report its own stalled provider independently of the cleanup worker.
OwnerWait ==
    /\ ownerAnswer = "waiting" /\ ownerTicks < WaitTicks /\ Design # "stalled"
    /\ ownerTicks' = ownerTicks + 1
    /\ ownerAnswer' = IF ownerTicks' = WaitTicks THEN "unconfirmed" ELSE ownerAnswer
    /\ UNCHANGED <<host, worker, held, signalled, caller, ticks, hadWorker>>

OwnerResult ==
    /\ ownerAnswer = "waiting" /\ (host # "cleaning" \/ Design = "scheduled")
    /\ ownerAnswer' = IF (host = "finished" /\ ~hadWorker) \/ Design = "scheduled" THEN "finished" ELSE "unconfirmed"
    /\ UNCHANGED <<host, worker, held, signalled, caller, ticks, ownerTicks, hadWorker>>

Next == FinishCleanup \/ CancelCleanup \/ RefuseCleanup \/ FinishWorker \/ SignalRelease \/ ObserveRelease
        \/ WaitOneTick \/ TryNextRemoval \/ OwnerWait \/ OwnerResult

Spec == Init /\ [][Next]_vars /\ WF_vars(WaitOneTick) /\ WF_vars(SignalRelease) /\ WF_vars(OwnerWait)

TypeOK == /\ host \in {"cleaning", "finished", "cancelled", "refused"} /\ worker \in BOOLEAN
          /\ held \in BOOLEAN /\ signalled \in BOOLEAN
          /\ caller \in {"waiting", "ready", "timedOut", "busy", "next"} /\ ticks \in 0..WaitTicks
          /\ ownerAnswer \in {"waiting", "unconfirmed", "finished"} /\ ownerTicks \in 0..WaitTicks
          /\ hadWorker \in BOOLEAN

ReservationEndsSafely == ~held => host = "cancelled" \/ (host \in {"finished", "refused"} /\ ~worker)
NoEarlySignal == signalled => ~held
NoOverlappingRemoval == caller = "next" => ~held /\ ~worker
WaitIsBounded == (caller = "waiting") ~> (caller # "waiting")
ReleaseReachesWaiters == ~held ~> signalled
OwnerReportIsBounded == <>(ownerAnswer # "waiting")
ConfirmedReportRequiresFinish == ownerAnswer = "finished" => host = "finished" /\ ~hadWorker
====
