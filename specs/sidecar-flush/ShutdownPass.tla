---------------------------- MODULE ShutdownPass ----------------------------
(* Shut down against a governance pass. Shut down stops the downloads one after
   the other: it takes each one's task away under the download list's lock and
   leaves its state "running", so the next start puts it back in the queue. A
   file that ends runs a governance pass on its own thread, also while Shut down
   is at work. That pass reads the list once under the lock, calls a running
   download without a task failed (it crashed), and starts waiting ones where a
   place is free. After Shut down has taken a task away, "no task" no longer
   means "crashed".

   What moves on its own: files end, a task crashes, the engine's regular pass
   comes due, you shut down. The files are not in here (SidecarFlush.tla). *)

EXTENDS Naturals, FiniteSets

CONSTANTS
  DESIGN      \* "closingFlag" (ShutdownPass.cfg), or a rejected design named in its .cfg

VARIABLES
  closing,    \* Shut down has begun: set under the list's lock before anything is stopped
  left,       \* downloads Shut down has not looked at yet
  st,         \* per download: "running", "waiting", "done" or "failed", as the list and the disk have it
  task,       \* per download: it has a live task
  crashed,    \* downloads whose task really crashed
  due,        \* a pass was asked for and has not begun
  acting,     \* a pass has read the list and acts on what it read
  dead        \* the running downloads that had no task when the pass read the list

vars == <<closing, left, st, task, crashed, due, acting, dead>>

Downloads == {"a", "b", "c"}
Places == 2   \* downloads at once

TypeOK ==
  /\ closing \in BOOLEAN /\ left \subseteq Downloads
  /\ st \in [Downloads -> {"running", "waiting", "done", "failed"}]
  /\ task \in [Downloads -> BOOLEAN]
  /\ crashed \subseteq Downloads /\ dead \subseteq Downloads
  /\ due \in BOOLEAN /\ acting \in BOOLEAN

\* Two downloads run and one waits for a place.
Init ==
  /\ closing = FALSE /\ left = {}
  /\ st = [d \in Downloads |-> IF d = "c" THEN "waiting" ELSE "running"]
  /\ task = [d \in Downloads |-> d # "c"]
  /\ crashed = {} /\ due = FALSE /\ acting = FALSE /\ dead = {}

Running == {d \in Downloads : st[d] = "running"}

\* ---- the downloads ----

FileEnds(d) ==
  /\ st[d] = "running" /\ task[d]
  /\ st' = [st EXCEPT ![d] = "done"] /\ task' = [task EXCEPT ![d] = FALSE]
  /\ due' = TRUE
  /\ UNCHANGED <<closing, left, crashed, acting, dead>>

TaskCrashes(d) ==
  /\ st[d] = "running" /\ task[d]
  /\ task' = [task EXCEPT ![d] = FALSE] /\ crashed' = crashed \cup {d}
  /\ UNCHANGED <<closing, left, st, due, acting, dead>>

\* The engine asks for a pass every so often. Shut down ends that first.
PassComesDue ==
  /\ ~closing /\ ~due
  /\ due' = TRUE
  /\ UNCHANGED <<closing, left, st, task, crashed, acting, dead>>

\* ---- Shut down ----

YouShutDown ==
  /\ ~closing
  /\ closing' = TRUE /\ left' = Downloads
  /\ UNCHANGED <<st, task, crashed, due, acting, dead>>

ShutdownStops(d) ==
  /\ d \in left
  /\ left' = left \ {d} /\ task' = [task EXCEPT ![d] = FALSE]
  /\ UNCHANGED <<closing, st, crashed, due, acting, dead>>

\* ---- a pass ----

\* One read under the lock. The shipped design looks at the flag in the same
\* step and does nothing once Shut down has begun.
PassReads ==
  /\ due /\ ~acting
  /\ due' = FALSE
  /\ IF closing /\ DESIGN # "passIgnoresShutdown"
       THEN UNCHANGED <<acting, dead>>
       ELSE /\ acting' = TRUE
            /\ dead' = {d \in Running : ~task[d]}
  /\ UNCHANGED <<closing, left, st, task, crashed>>

PassCallsFailed(d) ==
  /\ acting /\ d \in dead
  /\ dead' = dead \ {d}
  /\ st' = IF st[d] = "running" THEN [st EXCEPT ![d] = "failed"] ELSE st
  /\ UNCHANGED <<closing, left, task, crashed, due, acting>>

\* A place is looked for and taken in one step under the start lock, which Shut
\* down takes to set the flag. The shipped design has no free place from then on.
PassStarts(d) ==
  /\ acting /\ dead = {} /\ st[d] = "waiting"
  /\ Cardinality(Running) < Places
  /\ ~closing \/ DESIGN = "startIgnoresShutdown"
  /\ st' = [st EXCEPT ![d] = "running"] /\ task' = [task EXCEPT ![d] = TRUE]
  /\ UNCHANGED <<closing, left, crashed, due, acting, dead>>

PassEnds ==
  /\ acting /\ dead = {}
  /\ acting' = FALSE
  /\ UNCHANGED <<closing, left, st, task, crashed, due, dead>>

\* Everything is stopped and no pass is left.
Stopped == closing /\ left = {} /\ ~due /\ ~acting /\ UNCHANGED vars

Next ==
  \/ PassComesDue \/ YouShutDown \/ PassReads \/ PassEnds \/ Stopped
  \/ \E d \in Downloads :
       FileEnds(d) \/ TaskCrashes(d) \/ ShutdownStops(d) \/ PassCallsFailed(d) \/ PassStarts(d)

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
\* Rules

\* Only a download whose task crashed is ever called failed: Shut down fails none.
OnlyCrashesFail == \A d \in Downloads : st[d] = "failed" => d \in crashed

\* What Shut down has stopped stays stopped.
StoppedStaysStopped == closing => \A d \in Downloads \ left : ~task[d]
=============================================================================
