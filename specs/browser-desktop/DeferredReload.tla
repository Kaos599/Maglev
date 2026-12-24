---- MODULE DeferredReload ----
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, direction, turn, mode, served, snapshot, queued, matched, reloads, bad
vars == <<phase, direction, turn, mode, served, snapshot, queued, matched, reloads, bad>>

\* Up to two history-only traversals of one document. Only a network
\* start changes served. queued names the turn whose runnable was posted.
Init == /\ phase = "initial" /\ direction = "none" /\ turn = 0
        /\ served \in BOOLEAN /\ mode = served /\ snapshot = served /\ queued = 0
        /\ matched = FALSE /\ reloads = 0 /\ bad = FALSE

\* The next Back or Forward can arrive after history settles but before
\* the previous runnable dispatches. Its generation retires the old post.
Traverse(d) == /\ turn < 2 /\ reloads = 0 /\ phase \in {"initial", "ready", "done"}
               /\ phase' = "waiting" /\ direction' = d /\ turn' = turn + 1
               /\ snapshot' = IF Design = "resnapshot" THEN mode ELSE served
               /\ matched' = FALSE
               /\ UNCHANGED <<mode, served, queued, reloads, bad>>

Toggle == /\ phase \in {"waiting", "ready"} /\ mode' = ~mode
          \* A queued reload is cancelled when the preference returns to the served identity.
          /\ phase' = IF phase = "ready" /\ mode' = served THEN "cancelled" ELSE phase
          /\ UNCHANGED <<direction, turn, served, snapshot, queued, matched, reloads, bad>>

History(matches) == /\ phase = "waiting"
                    /\ IF matches \/ Design = "mismatch"
                       THEN /\ matched' = matches
                            /\ queued' = IF mode # snapshot THEN turn ELSE 0
                            /\ phase' = IF mode # snapshot THEN "ready" ELSE "done"
                       ELSE /\ UNCHANGED <<phase, queued, matched>>
                    /\ UNCHANGED <<direction, turn, mode, served, snapshot, reloads, bad>>

\* Stop, replacement and a new network load invalidate any queued identity reload.
Cancel(reason) == /\ phase \in {"waiting", "ready"} /\ phase' = "cancelled"
                  /\ served' = IF reason = "network" THEN mode ELSE served
                  /\ UNCHANGED <<direction, turn, mode, snapshot, queued, matched, reloads, bad>>

Dispatch == /\ (phase = "ready" /\ queued = turn /\ mode # snapshot)
                \/ (Design = "stale" /\ phase = "cancelled" /\ queued # 0)
                \/ (Design = "oldTurn" /\ queued # 0 /\ queued # turn)
                \/ (Design = "duplicate" /\ phase = "done" /\ reloads = 1)
          /\ Design # "lost"
          /\ bad' = (bad \/ phase # "ready" \/ queued # turn \/ ~matched \/ mode = served)
          /\ reloads' = reloads + 1 /\ served' = mode /\ queued' = 0
          /\ phase' = "done" /\ UNCHANGED <<direction, turn, snapshot, mode, matched>>

Eager == /\ Design = "eager" /\ phase = "waiting" /\ mode # served /\ reloads = 0
         /\ reloads' = 1 /\ bad' = TRUE /\ served' = mode
         /\ UNCHANGED <<phase, direction, turn, mode, snapshot, queued, matched>>

Next == (\E d \in {"back", "forward"} : Traverse(d)) \/ Toggle
        \/ History(TRUE) \/ History(FALSE)
        \/ (\E r \in {"stop", "replacement", "network"} : Cancel(r))
        \/ Dispatch \/ Eager \/ (phase \in {"done", "cancelled"} /\ UNCHANGED vars)

Spec == Init /\ [][Next]_vars /\ WF_vars(Dispatch)
SafeReload == ~bad
AtMostOne == reloads <= 1
SettledMode == phase = "done" => served = mode
ReadySettles == (phase = "ready") ~> (phase # "ready")
====
