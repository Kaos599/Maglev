------------------------- MODULE TimedRecovery -------------------------
EXTENDS Naturals
\* Consecutive refusals of extra connections. Hints are in seconds.
\* Zero represents either no hint or zero. The clock omits additive jitter.
VARIABLES survivors, phase, attempts, fast, delay, floor, broken
vars == <<survivors, phase, attempts, fast, delay, floor, broken>>
Max(a,b) == IF a > b THEN a ELSE b
Init ==
  /\ survivors \in 0..3
  /\ phase = "opening"
  /\ attempts = 0
  /\ fast \in BOOLEAN
  /\ delay = 0
  /\ floor = 0
  /\ broken = FALSE

Refuse(hint, fresh) ==
  /\ phase \in {"opening", "wait", "probe", "due"}
  /\ attempts < 4
  /\ LET same == phase = "wait"
         short == phase = "probe" /\ survivors = 1 /\ attempts = 1 /\ fresh
         count == IF same THEN attempts ELSE attempts + 1
         hinted == fast /\ survivors > 0 /\ hint > 0 /\ (phase = "opening" \/ same \/ short)
         base == IF hinted THEN 1 ELSE 2
         localWait == IF survivors = 0 THEN 30 ELSE base * 2^(count - 1)
     IN /\ delay' = Max(delay, Max(hint, localWait))
        /\ floor' = Max(floor, hint)
        /\ fast' = hinted
        /\ attempts' = count
        /\ phase' = "wait"
        /\ broken' = broken \/ (hinted /\ (~fast \/ hint = 0 \/ phase = "due"))
  /\ UNCHANGED survivors

\* A pending deadline can expire once. If no progress is observed, the
\* coordinator remains due until a report or a completion shows progress.
Wake ==
  /\ phase = "wait"
  /\ delay > 0
  /\ phase' = "due"
  /\ delay' = 0
  /\ floor' = 0
  /\ UNCHANGED <<survivors, attempts, fast, broken>>

Probe ==
  /\ phase = "due"
  /\ survivors > 0
  /\ phase' = "probe"
  /\ broken' = broken \/ delay > 0 \/ floor > 0
  /\ UNCHANGED <<survivors, attempts, fast, delay, floor>>

Next == (\E hint \in {0,1,10}, fresh \in BOOLEAN : Refuse(hint, fresh)) \/ Wake \/ Probe
Spec == Init /\ [][Next]_vars
ServerFloor == ~broken /\ delay >= floor
ShortBound == attempts > 0 /\ fast => survivors > 0 /\ (attempts = 1 \/ (attempts = 2 /\ survivors = 1))
FullWait == phase = "wait" /\ (~fast \/ attempts > 2) => delay >= 2^attempts
OneWake == (delay > 0) = (phase = "wait")
========================================================================
