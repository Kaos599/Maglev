------------------------------ MODULE JoinTries ------------------------------
(* Which waiting join runs, and when Maglev stops trying one.

   Android restarts Maglev by itself after it closed in the background, and
   every waiting join starts again. When a join is what closed Maglev (it runs
   out of memory), Maglev closes at every start, forever. So Maglev must stop
   trying that join, and only that one: joins run side by side, so a join next
   to it was cut short just the same and is not to blame. Nor is a join that
   was running when the phone restarted or Android wanted the memory.

   The design: a join is marked on disk before it starts and unmarked when it
   ends. At the next start Android says how Maglev ended. After a crash the
   marked joins are suspects, and while there is a suspect joins run one at a
   time. A crash with one join marked counts against it; a crash with several
   counts against none, because no one can tell. After MAX_TRIES counted
   crashes the join is not started again: it waits for your Try again.

   StreamJoin.tla has the files of one join. This one has two downloads and no
   files. *)

EXTENDS Integers

CONSTANTS
  DESIGN  \* "alone" (the design that ships), "everyStart" (each join counted as it started, side by side),
          \* "killsCount" (any end of Maglev counted) or "joinForever" (Maglev 1.7), all rejected

MAX_TRIES == 3  \* JoinTries.MAX

Downloads == {"a", "b"}

VARIABLES
  bad,      \* the downloads whose join closes Maglev every time it runs; never changes
  app,      \* "up" or "closed"
  ended,    \* how Maglev last ended, as Android tells it: "no", "crash" or "kill"
  state,    \* per download, the engine's record, saved: "waiting", "ended" (joined or failed) or "stopped"
  joining,  \* the joins running now, in memory
  marked,   \* saved: joins that started and haven't ended
  suspect,  \* saved: joins that were running in a crash and haven't ended since
  tries,    \* saved, per download: crashes counted against its join
  crashes   \* only for the rules, per download: crashes its join has caused since it began to wait

vars == <<bad, app, ended, state, joining, marked, suspect, tries, crashes>>

TypeOK ==
  /\ bad \subseteq Downloads
  /\ app \in {"up", "closed"}
  /\ ended \in {"no", "crash", "kill"}
  /\ state \in [Downloads -> {"waiting", "ended", "stopped"}]
  /\ joining \subseteq Downloads
  /\ marked \subseteq Downloads
  /\ suspect \subseteq Downloads
  /\ tries \in [Downloads -> 0..MAX_TRIES]
  /\ crashes \in [Downloads -> 0..(MAX_TRIES + 2)]

Init ==
  /\ bad \in SUBSET Downloads
  /\ app = "up"
  /\ ended = "no"
  /\ state = [d \in Downloads |-> "waiting"]
  /\ joining = {}
  /\ marked = {}
  /\ suspect = {}
  /\ tries = [d \in Downloads |-> 0]
  /\ crashes = [d \in Downloads |-> 0]

OneAtATime == DESIGN \in {"alone", "killsCount"}

\* The mark is on disk before the join reads or writes anything.
\* "everyStart" counted the try here, with no word on how Maglev ended.
JoinStarts(d) ==
  /\ app = "up"
  /\ state[d] = "waiting"
  /\ d \notin joining
  /\ tries[d] < MAX_TRIES
  /\ (OneAtATime /\ suspect # {}) => joining = {}
  /\ joining' = joining \cup {d}
  /\ marked' = marked \cup {d}
  /\ tries' = IF DESIGN = "everyStart" THEN [tries EXCEPT ![d] = @ + 1] ELSE tries
  /\ UNCHANGED <<bad, app, ended, state, suspect, crashes>>

\* The engine is told, the row says what happened and offers Try again.
MaglevGivesUp(d) ==
  /\ app = "up"
  /\ state[d] = "waiting"
  /\ d \notin joining
  /\ tries[d] = MAX_TRIES
  /\ state' = [state EXCEPT ![d] = "stopped"]
  /\ suspect' = suspect \ {d}
  /\ tries' = [tries EXCEPT ![d] = 0]
  /\ UNCHANGED <<bad, app, ended, joining, marked, crashes>>

\* The join is done, or failed with an error: either way it did not close Maglev.
JoinEnds(d) ==
  /\ app = "up"
  /\ d \in joining
  /\ d \notin bad
  /\ state' = [state EXCEPT ![d] = "ended"]
  /\ joining' = joining \ {d}
  /\ marked' = marked \ {d}
  /\ suspect' = suspect \ {d}
  /\ tries' = [tries EXCEPT ![d] = 0]
  /\ UNCHANGED <<bad, app, ended, crashes>>

JoinClosesMaglev(d) ==
  /\ app = "up"
  /\ d \in joining
  /\ d \in bad
  /\ app' = "closed"
  /\ ended' = "crash"
  /\ joining' = {}
  \* Counting stops one past what the rule allows, so the states stay finite when it breaks.
  /\ crashes' = [crashes EXCEPT ![d] = IF @ < MAX_TRIES + 2 THEN @ + 1 ELSE @]
  /\ UNCHANGED <<bad, state, marked, suspect, tries>>

\* The phone restarts, Android wants the memory, or you stop Maglev.
AndroidKillsMaglev ==
  /\ app = "up"
  /\ app' = "closed"
  /\ ended' = "kill"
  /\ joining' = {}
  /\ UNCHANGED <<bad, state, marked, suspect, tries, crashes>>

\* Maglev reads the marks before its first join. The marks, suspects and counts are saved together.
MaglevStarts ==
  /\ app = "closed"
  /\ app' = "up"
  /\ marked' = {}
  /\ IF OneAtATime /\ (ended = "crash" \/ DESIGN = "killsCount")
       THEN /\ suspect' = suspect \cup marked
            /\ tries' = [d \in Downloads |-> IF marked = {d} /\ tries[d] < MAX_TRIES THEN tries[d] + 1 ELSE tries[d]]
       ELSE UNCHANGED <<suspect, tries>>
  /\ ended' = "no"
  /\ UNCHANGED <<bad, state, joining, crashes>>

YouRetry(d) ==
  /\ app = "up"
  /\ state[d] = "stopped"
  /\ state' = [state EXCEPT ![d] = "waiting"]
  /\ crashes' = [crashes EXCEPT ![d] = 0]
  /\ UNCHANGED <<bad, app, ended, joining, marked, suspect, tries>>

Next ==
  \/ \E d \in Downloads :
       \/ JoinStarts(d)
       \/ MaglevGivesUp(d)
       \/ JoinEnds(d)
       \/ JoinClosesMaglev(d)
       \/ YouRetry(d)
  \/ AndroidKillsMaglev
  \/ MaglevStarts

Spec == Init /\ [][Next]_vars

\* Rules.

\* A join that closes Maglev does it MAX_TRIES times, once more when another join ran beside it the first time, and
\* then waits for your Try again.
NoEndlessTries == \A d \in Downloads : crashes[d] <= MAX_TRIES + 1

\* Maglev never stops trying a join that did not close it, whatever ran beside it and however often Android ended Maglev.
OnlyTheCulpritStops == \A d \in Downloads : state[d] = "stopped" => d \in bad

\* While there is a suspect, no two joins run together, so the next crash has one possible cause.
SuspectsRunAlone == suspect # {} => \A d, e \in joining : d = e
=============================================================================
