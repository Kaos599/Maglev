---- MODULE BulkRemoval ----
EXTENDS Naturals

CONSTANTS Design, WaitTicks
VARIABLES host, worker, held, signalled, caller, ticks
vars == <<host, worker, held, signalled, caller, ticks>>

\* A removal has reserved a folder. It may share that reservation with its old copy worker.
Init ==
    /\ host = "cleaning" /\ worker \in BOOLEAN /\ held = TRUE /\ signalled = FALSE
    /\ caller = "waiting" /\ ticks = 0

FinishCleanup ==
    /\ host = "cleaning"
    /\ host' = "finished" /\ held' = worker
    /\ signalled' = (Design = "early")
    /\ UNCHANGED <<worker, caller, ticks>>

CancelCleanup ==
    /\ host = "cleaning"
    /\ host' = "cancelled" /\ held' = FALSE
    /\ UNCHANGED <<worker, signalled, caller, ticks>>

FinishWorker ==
    /\ worker
    /\ worker' = FALSE /\ held' = (host = "cleaning")
    /\ UNCHANGED <<host, signalled, caller, ticks>>

\* Dispatching completion can lag behind removing the reservation.
SignalRelease ==
    /\ ~held /\ ~signalled
    /\ signalled' = TRUE
    /\ UNCHANGED <<host, worker, held, caller, ticks>>

ObserveRelease ==
    /\ caller = "waiting" /\ signalled
    /\ caller' = "ready"
    /\ UNCHANGED <<host, worker, held, signalled, ticks>>

\* The caller can give up waiting. Its timeout does not touch the reservation.
WaitOneTick ==
    /\ caller = "waiting" /\ ticks < WaitTicks
    /\ ticks' = ticks + 1
    /\ caller' = IF ticks' = WaitTicks THEN "timedOut" ELSE caller
    /\ UNCHANGED <<host, worker, held, signalled>>

\* The next call still checks ownership, even if the earlier wait timed out or cancelled its cleanup.
TryNextRemoval ==
    /\ caller \in {"ready", "timedOut", "busy"}
    /\ caller' = IF (~held /\ ~worker) \/ (Design = "bypass" /\ caller = "timedOut")
                 THEN "next" ELSE "busy"
    /\ UNCHANGED <<host, worker, held, signalled, ticks>>

Next == FinishCleanup \/ CancelCleanup \/ FinishWorker \/ SignalRelease \/ ObserveRelease
        \/ WaitOneTick \/ TryNextRemoval

Spec == Init /\ [][Next]_vars /\ WF_vars(WaitOneTick) /\ WF_vars(SignalRelease)

TypeOK == /\ host \in {"cleaning", "finished", "cancelled"} /\ worker \in BOOLEAN
          /\ held \in BOOLEAN /\ signalled \in BOOLEAN
          /\ caller \in {"waiting", "ready", "timedOut", "busy", "next"} /\ ticks \in 0..WaitTicks

ReservationEndsSafely == ~held => host = "cancelled" \/ (host = "finished" /\ ~worker)
NoEarlySignal == signalled => ~held
NoOverlappingRemoval == caller = "next" => ~held /\ ~worker
WaitIsBounded == (caller = "waiting") ~> (caller # "waiting")
ReleaseReachesWaiters == ~held ~> signalled
====
