---- MODULE DeviceSession ----
EXTENDS Naturals, FiniteSets
CONSTANT Design
VARIABLES latest, retry, queued, running, native, stale, callbacks
vars == <<latest, retry, queued, running, native, stale, callbacks>>
\* An old start or poll, then dismissal and another sign-in on the same service.
Init == /\ latest = 1 /\ retry \in {{1}, {}}
        /\ queued = {1} \ retry /\ running = {} /\ native = 1 /\ stale = FALSE
        /\ callbacks = {"timer", "poll", "cancel"}
Reserve ==
  /\ latest < 3 /\ latest' = latest + 1
  /\ queued' = queued \cup {latest'}
  /\ UNCHANGED <<retry,running,native,stale,callbacks>>
Retry ==
  /\ retry = {1} /\ retry' = {}
  /\ LET send == latest = 1 \/ Design = "replay"
     IN /\ queued' = IF send THEN queued \cup {1} ELSE queued
        /\ stale' = (stale \/ (send /\ latest # 1))
  /\ UNCHANGED <<latest,running,native,callbacks>>
Dispatch(i) ==
  /\ i \in queued /\ queued' = queued \ {i}
  /\ (running = {} \/ Design = "overlap")
  /\ LET send == i = latest \/ Design = "late"
     IN /\ running' = IF send THEN running \cup {i} ELSE running
        /\ stale' = (stale \/ (send /\ i # latest))
  /\ UNCHANGED <<latest,retry,native,callbacks>>
Return(i) ==
  /\ i \in running /\ running' = running \ {i}
  \* Rust writes by service. A late call must never overwrite the next device session.
  /\ native' = i
  /\ stale' = (stale \/ (i # latest /\ Design = "publish") \/ native > i)
  /\ UNCHANGED <<latest,retry,queued,callbacks>>
StaleCallback(k) ==
  /\ k \in callbacks /\ latest = 3 /\ native = 3
  /\ callbacks' = callbacks \ {k}
  /\ stale' = (stale \/ (k = "timer" /\ Design = "lateTimer")
                      \/ (k = "poll" /\ Design = "adoptPoll")
                      \/ (k = "cancel" /\ Design = "adoptCancel"))
  /\ UNCHANGED <<latest,retry,queued,running,native>>
Next == Reserve \/ Retry \/ (\E i \in 1..3 : Dispatch(i) \/ Return(i))
        \/ (\E k \in callbacks : StaleCallback(k))
Spec == Init /\ [][Next \/ UNCHANGED vars]_vars /\ WF_vars(Next)
Current == ~stale /\ Cardinality(running) <= 1
Settled == <>[](latest = 3 /\ native = 3 /\ running = {} /\ queued = {} /\ retry = {} /\ callbacks = {})
====
