------------------------- MODULE BackgroundJobs -------------------------
CONSTANT Independent
VARIABLES watch, backup, watchJob, delay
vars == <<watch, backup, watchJob, delay>>

Init == watch = 0 /\ backup = FALSE /\ watchJob = 0 /\ delay = 0
Cadence == delay = IF backup THEN 60 ELSE watch
WatchEnabled == (watchJob = 0) = (watch = 0)

\* Replacing a registration only when its interval changes preserves the pending wake.
Sync(minutes, enabled) ==
    /\ watch' = minutes /\ backup' = enabled
    /\ watchJob' = IF minutes # 0 /\ enabled /\ ~Independent THEN 60 ELSE minutes
    /\ delay' = IF watchJob' # watchJob THEN
                    IF watchJob' = 0 /\ enabled THEN 60 ELSE watchJob'
                ELSE IF watchJob # 0 THEN delay
                ELSE IF enabled THEN 60 ELSE 0

\* Expo may restore either consumer last. Its interval sets the delay for later wakes.
Restore ==
    /\ UNCHANGED <<watch, backup, watchJob>>
    /\ delay' \in (IF backup THEN {60} ELSE {}) \cup (IF watchJob # 0 THEN {watchJob} ELSE {})

Next == Sync(watch, ~backup) \/ Restore \/ (\E minutes \in {0, 60, 360, 1440}: Sync(minutes, backup))
Spec == Init /\ [][Next]_vars
========================================================================
