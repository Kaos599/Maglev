---- MODULE RunningTorrentRecovery ----
EXTENDS Naturals
CONSTANT Design
VARIABLES running, remaining, timed, activePoll, laterPolls, sends
vars == <<running, remaining, timed, activePoll, laterPolls, sends>>

(* The required hold's first send failed without taking effect. The row is
   already running and the inputs remain unchanged through the burst. *)
Init ==
    /\ running = TRUE /\ remaining = 3 /\ timed = 0
    /\ activePoll = FALSE /\ laterPolls = 0 /\ sends = 0

PollDuringBurst ==
    /\ remaining > 0 /\ ~activePoll
    /\ activePoll' = TRUE
    /\ sends' = IF Design = "duplicate" THEN sends + 1 ELSE sends
    /\ UNCHANGED <<running, remaining, timed, laterPolls>>

TimerFails ==
    /\ remaining > 0 /\ remaining' = remaining - 1 /\ timed' = timed + 1
    /\ UNCHANGED <<running, activePoll, laterPolls, sends>>

LaterEvaluation ==
    /\ remaining = 0 /\ running /\ laterPolls < 2
    /\ laterPolls' = laterPolls + 1
    /\ sends' = IF Design = "ignore" THEN sends ELSE sends + 1
    /\ remaining' = IF Design = "rearm" /\ laterPolls = 0 THEN 3 ELSE remaining
    /\ running' = (Design = "ignore" \/ laterPolls = 0)
    /\ UNCHANGED <<timed, activePoll>>

Next == PollDuringBurst \/ TimerFails \/ LaterEvaluation
Spec == Init /\ [][Next]_vars /\ WF_vars(TimerFails) /\ WF_vars(LaterEvaluation)

BoundedTimer == remaining + timed = 3
NoDuplicateSend == sends <= laterPolls
RunningTorrentRecovers == <>(~running)
====
