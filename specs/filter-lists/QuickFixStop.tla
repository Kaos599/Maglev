---------------------------- MODULE QuickFixStop ----------------------------
(* The stop rule of the quick-fix check (FilterLists.tla, StartQuickFix).

   A changed quick fix means building every list again beside the engine in
   use. On a phone where that takes too long, or takes Maglev down, it would
   happen every 8 hours. So Maglev counts the compiles in a row that didn't
   end in time, and after two it makes no such check any more, until you tap
   Update now or Maglev is updated. The daily update brings the quick fixes
   too, so the list still gets newer.

   A compile in Rust can't be stopped. When its time runs out the job ends,
   but the work goes on ("rest") and may still take Maglev down. So the end of
   the job says nothing about the compile: only an answer within its time does.
   An answer that says no (a text the engine refuses, a failed canary) is one
   too: the phone could do the work.

   This has nothing to do with the texts or the switches, and a count in
   FilterLists.tla would make that model too big to check on every pull
   request, so it is a small one of its own. *)

EXTENDS Naturals

CONSTANT
  DESIGN      \* "chosen" (QuickFixStop.cfg) or a rejected design named by its .cfg

MaxLost == 2  \* compiles in a row that may end without an answer in time

VARIABLES
  proc,       \* the app process: "up" or "down"
  run,        \* the quick-fix job: "none", "asked" (a new text is staged, its compile waits for a slot in Rust), "on" (it
              \* compiles) or "letOff" (it compiles, and Update now was tapped since it started)
  rest,       \* quick-fix compiles whose time ran out and that are still running in Rust
  count,      \* the saved count the check looks at
  lost        \* ghost: the compiles in a row that really ended without an answer in time, since the last answer, tap or app update

vars == <<proc, run, rest, count, lost>>

TypeOK ==
  /\ proc \in {"up", "down"}
  /\ run \in {"none", "asked", "on", "letOff"}
  /\ rest \in 0..2
  /\ count \in 0..MaxLost
  /\ lost \in 0..(MaxLost + 1)

Init ==
  /\ proc = "up"
  /\ run = "none"
  /\ rest = 0
  /\ count = 0
  /\ lost = 0

OneMoreLost == IF lost <= MaxLost THEN lost + 1 ELSE lost

\* The check found a changed text. "clearedOnReturn" (the code before this
\* rule) counts here, before the wait for a slot.
Check ==
  /\ proc = "up"
  /\ run = "none"
  /\ count < MaxLost
  /\ run' = "asked"
  /\ count' = IF DESIGN = "clearedOnReturn" THEN count + 1 ELSE count
  /\ UNCHANGED <<proc, rest, lost>>

\* The compile starts in Rust, beside at most one other. The count is saved
\* just before, so a start after a kill finds it.
Starts ==
  /\ run = "asked"
  /\ rest < 2
  /\ run' = "on"
  /\ count' = IF DESIGN = "clearedOnReturn" THEN count ELSE count + 1
  /\ UNCHANGED <<proc, rest, lost>>

\* It never starts: a switch gave the job up, or two compiles ran in Rust for
\* as long as it waited. That says nothing about the phone, for or against.
\* "clearedOnReturn" takes it for a good end.
NeverStarts ==
  /\ run = "asked"
  /\ run' = "none"
  /\ count' = IF DESIGN = "clearedOnReturn" THEN 0 ELSE count
  /\ UNCHANGED <<proc, rest, lost>>

\* Rust answers in time: a new engine, a refused text, a failed canary or a
\* file error. A switch tapped meanwhile changes nothing here. With an engine
\* that is behind the switches (Swap in FilterLists.tla), the same job compiles
\* once more, and that compile is a try of its own.
Answers == \E behind \in BOOLEAN :
  /\ run \in {"on", "letOff"}
  /\ run' = IF behind THEN "asked" ELSE "none"
  /\ count' = IF DESIGN = "clearedOnReturn" /\ behind THEN count ELSE 0
  /\ lost' = 0
  /\ UNCHANGED <<proc, rest>>

\* Its time runs out. The job ends, the work in Rust goes on. "clearedOnReturn"
\* clears the count, as the job has returned.
TimeOut ==
  /\ run \in {"on", "letOff"}
  /\ run' = "none"
  /\ rest' = rest + 1
  /\ lost' = IF run = "on" THEN OneMoreLost ELSE lost
  /\ count' = IF DESIGN = "clearedOnReturn" THEN 0 ELSE count
  /\ UNCHANGED proc

\* A compile whose time had run out ends after all. It was too slow all the
\* same, so it stays counted. "lateIsFine" clears the count.
EndsLate ==
  /\ rest > 0
  /\ rest' = rest - 1
  /\ count' = IF DESIGN = "lateIsFine" THEN 0 ELSE count
  /\ UNCHANGED <<proc, run, lost>>

\* The daily update, which Maglev also makes by itself while it is open. It
\* waits for the job, but says nothing about its count, whether it ends well or
\* not. "dailyClears" (the code before this rule) took that one for a tap.
DailyUpdate ==
  /\ proc = "up"
  /\ count' = IF DESIGN = "dailyClears" THEN 0 ELSE count
  /\ UNCHANGED <<proc, run, rest, lost>>

\* You tap Update now: the count begins anew, and a compile that runs right
\* now is let off.
UpdateNow ==
  /\ proc = "up"
  /\ count' = 0
  /\ lost' = 0
  /\ run' = IF run = "on" THEN "letOff" ELSE run
  /\ UNCHANGED <<proc, rest>>

\* The process ends, by the compile or for a reason of Android's own.
Dies ==
  /\ proc = "up"
  /\ proc' = "down"
  /\ lost' = IF run = "on" THEN OneMoreLost ELSE lost
  /\ run' = "none"
  /\ rest' = 0
  /\ UNCHANGED count

Opens ==
  /\ proc = "down"
  /\ proc' = "up"
  /\ \E updated \in BOOLEAN :
       /\ count' = IF updated THEN 0 ELSE count
       /\ lost' = IF updated THEN 0 ELSE lost
  /\ UNCHANGED <<run, rest>>

Next ==
  \/ Check \/ Starts \/ NeverStarts \/ Answers \/ TimeOut \/ EndsLate
  \/ DailyUpdate \/ UpdateNow \/ Dies \/ Opens

Spec == Init /\ [][Next]_vars

\* Rules.

\* No third compile in a row without an answer in time.
StopsAfterTwo == lost <= MaxLost

\* Each one is in the saved count, from the moment it starts and for as long as
\* its work in Rust may go on, so a process that dies then forgets none.
NoneForgotten == lost + (IF run = "on" THEN 1 ELSE 0) <= count

\* Nothing else is counted: a check that never compiled can't stop the next one.
NothingElseCounts == run \in {"none", "asked"} => count <= lost
=============================================================================
