------------------------------ MODULE PartTakeover ------------------------------
(* A link download split into parts: a connection that is done takes over the
   tail of a slow one, so the slowest connection no longer decides alone when
   the file is there. Everything here is on one network; BoostMode.tla has the
   steps between Wi-Fi and mobile data.

   What moves on its own:
   - The slow part's task goes on writing the whole time. Nobody stops it.
   - The taker asks the server for the tail first. It owns nothing until the
     server has answered with exactly that range.
   - The server may refuse one more connection, stop giving ranges (an address
     that ran out, another server behind the same name), or say nothing.
   - The connection that took a tail may break, so the tail needs one more
     request the download would not have made without the takeover. Any answer
     may come to it: a refusal, something else than the range, a web page.
   - The server may refuse the download itself: a request of its only
     connection. It may also say how long to leave it alone.
   - The network changes, you pause, Android closes Maglev.

   The rules that matter:
   - A byte is only ever written by the part that owns it at that moment, so a
     task whose tail was taken can't write into it afterwards.
   - A takeover that comes to nothing costs nothing: the slow connection still
     has all it had, and a tail the server gives once and then no more waits
     until the other parts are done.
   - A refused extra connection only means fewer connections. A free connection
     the server does give goes to the next part at once. Only when the server
     refuses the download itself does nothing ask until its time is over.
   - The resume file never claims a byte that isn't in the file. *)

EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS
  Last,       \* the last unit of the file: units are 0..Last
  First,      \* the last unit of the first of the two planned parts
  Conns,      \* the connections the person allows
  MaxParts,   \* how many parts a layout may hold
  MaxDeaths,  \* how many times Android may close Maglev in one run
  DESIGN      \* "shipped", or a rejected design named in its .cfg

VARIABLES
  app,        \* "up", "paused", "dead" or "done"
  deaths,     \* times Android closed Maglev so far
  layout,     \* the parts: start, end, and pos, the first unit not written yet (memory)
  saved,      \* the layout in the resume file (disk)
  file,       \* units whose bytes are in the part file (disk)
  task,       \* per part: "none", "run", or "landing" while its unit pos is being written
  taker,      \* the takeover being asked for: part 0 when there is none
  room,       \* connections the server takes, as far as Maglev knows
  ranges,     \* the server still answers a range with that range
  single,     \* splitting is over: one connection for the rest
  unasked,    \* parts cut out before the server answered for them (a rejected design)
  tails,      \* parts of this run that began as a taken tail
  aside,      \* tails the server did not give again, and parts out of tries: they wait for the other parts
  resting,    \* the server refused the download itself: nothing asks before its time is over
  late,       \* units a task told to stop may still write while its part is queued (a rejected design)
  strayWrite, \* some unit was written by a part that did not own it
  paidForIt   \* a takeover ended the split, or stopped the parts that were at work

vars == <<app, deaths, layout, saved, file, task, taker, room, ranges, single,
          unasked, tails, aside, resting, late, strayWrite, paidForIt>>
Cuts == <<unasked, tails, aside>>

Units == 0..Last
Ids == 1..MaxParts
NoTaker == [part |-> 0, mid |-> 0, end |-> 0]
Plan == <<[start |-> 0, end |-> First, pos |-> 0],
          [start |-> First + 1, end |-> Last, pos |-> First + 1]>>
NoTasks == [p \in Ids |-> "none"]

TypeOK ==
  /\ app \in {"up", "paused", "dead", "done"} /\ deaths \in 0..MaxDeaths
  /\ Len(layout) \in 1..MaxParts /\ Len(saved) \in 1..MaxParts
  /\ file \subseteq Units
  /\ task \in [Ids -> {"none", "run", "landing"}]
  /\ taker.part \in 0..MaxParts
  /\ room \in 1..Conns
  /\ ranges \in BOOLEAN /\ single \in BOOLEAN
  /\ unasked \subseteq Ids /\ tails \subseteq Ids /\ aside \subseteq Ids /\ late \subseteq Units
  /\ resting \in BOOLEAN /\ strayWrite \in BOOLEAN /\ paidForIt \in BOOLEAN

Init ==
  /\ app = "up" /\ deaths = 0
  /\ layout = Plan /\ saved = Plan /\ file = {}
  /\ task = NoTasks /\ taker = NoTaker
  /\ room = Conns /\ ranges = TRUE /\ single = FALSE
  /\ unasked = {} /\ tails = {} /\ aside = {}
  /\ resting = FALSE /\ late = {} /\ strayWrite = FALSE /\ paidForIt = FALSE

Parts(l) == 1..Len(l)
Left(p) == layout[p].pos <= layout[p].end
Asking == IF taker.part = 0 THEN 0 ELSE 1
Open == Cardinality({p \in Ids : task[p] # "none"}) + Asking
Waiting == {p \in Parts(layout) : Left(p) /\ task[p] = "none" /\ p \notin aside}
\* No connection is at work and no other part waits for one (tails set aside do
\* not count): the download can't get further without this part.
Alone(p) == Open = 0 /\ Waiting = {p}
\* No write is under way: what the coordinator waits for before it ends a run.
Quiet == \A p \in Ids : task[p] # "landing"
\* Units being written at this moment, by their position in the file.
Landing == {layout[p].pos : p \in {q \in Parts(layout) : task[q] = "landing"}}
\* A part may ask the server: a connection is free, and no break is running.
MayAsk == app = "up" /\ Open < room /\ ~resting
\* The first unit after what a part has written or is writing right now.
Claimed(p) == IF task[p] = "landing" THEN layout[p].pos + 1 ELSE layout[p].pos

-----------------------------------------------------------------------------
\* A part

PartStarts(p) ==
  /\ MayAsk /\ p \in Waiting
  /\ ranges \/ single
  /\ task' = [task EXCEPT ![p] = "run"]
  \* One connection to a server without ranges gets the file from the start.
  /\ layout' = IF ranges THEN layout ELSE [layout EXCEPT ![p].pos = 0]
  /\ unasked' = unasked \ {p}
  /\ UNCHANGED <<late, app, deaths, saved, file, taker, room, ranges, single, tails, aside, resting, strayWrite, paidForIt>>

\* 429 or 503, or a 401, 403, 404 or 410 while another connection is at work, which
\* may be about one too many: the part waits, and the count drops to what the server
\* took. With no other connection open a 429 or 503 refused the download itself, so it is
\* left alone for as long as it said. The rejected design does that after any refusal.
PartRefused(p) ==
  /\ MayAsk /\ p \in Waiting /\ ~single
  /\ room' = IF Open = 0 THEN 1 ELSE Open
  /\ resting' = (Open = 0 \/ DESIGN = "restForAnyRefusal")
  /\ UNCHANGED <<late, app, deaths, layout, saved, file, task, taker, ranges, single, Cuts, strayWrite, paidForIt>>

RestEnds ==
  /\ app = "up" /\ resting
  /\ resting' = FALSE
  /\ UNCHANGED <<late, app, deaths, layout, saved, file, task, taker, room, ranges, single, Cuts, strayWrite, paidForIt>>

\* Later there is room for one more again.
RoomAgain ==
  /\ app = "up" /\ room < Conns /\ Open = room
  /\ room' = room + 1
  /\ UNCHANGED <<late, app, deaths, layout, saved, file, task, taker, ranges, single, Cuts, resting, strayWrite, paidForIt>>

\* The units written from the start of the file without a gap.
Prefix == CHOOSE n \in 0..(Last + 1) :
  /\ \A u \in 0..Last : u < n => \E p \in Parts(layout) : u >= layout[p].start /\ u < layout[p].pos
  /\ n <= Last => ~\E p \in Parts(layout) : n >= layout[p].start /\ n < layout[p].pos

\* A part that needs a new request gets anything but its range: every task ends,
\* then one connection goes on from the bytes without a gap. A tail ends the
\* split only when nothing else is left to do. The rejected design treats it
\* like any other part.
PartAnsweredOddly(p) ==
  /\ MayAsk /\ p \in Waiting /\ ~ranges /\ ~single /\ Quiet
  /\ p \in tails => Alone(p) \/ DESIGN = "tailEndsSplit"
  /\ single' = TRUE
  /\ layout' = <<[start |-> 0, end |-> Last, pos |-> Prefix]>>
  /\ saved' = layout'
  /\ task' = NoTasks /\ taker' = NoTaker
  /\ paidForIt' = (paidForIt \/ p \in unasked \/ (p \in tails /\ ~Alone(p)))
  /\ unasked' = {} /\ tails' = {} /\ aside' = {}
  /\ UNCHANGED <<late, app, deaths, file, room, ranges, resting, strayWrite>>

\* A part that needs a new request gets an answer that stops the download: a web
\* page, a refusal as from a link that ran out, or none after every try. The
\* layout is kept, and the download waits for a new link or for you. A tail does
\* this only when nothing else is left to do. The rejected design lets it stop
\* the parts that are at work.
PartStopsTheRun(p) ==
  /\ MayAsk /\ p \in Waiting /\ ~single /\ Quiet
  /\ p \in tails => Alone(p) \/ DESIGN = "tailStopsRun"
  /\ app' = "paused" /\ saved' = layout
  /\ task' = NoTasks /\ taker' = NoTaker
  /\ paidForIt' = (paidForIt \/ p \in unasked \/ (p \in tails /\ ~Alone(p)))
  /\ UNCHANGED <<late, deaths, layout, file, room, ranges, single, Cuts, resting, strayWrite>>

\* Before a write, the task claims the bytes under the layout's lock: only what
\* is still its own.
PartClaims(p) ==
  /\ app = "up" /\ p \in Parts(layout) /\ task[p] = "run" /\ Left(p)
  /\ task' = [task EXCEPT ![p] = "landing"]
  /\ UNCHANGED <<late, app, deaths, layout, saved, file, taker, room, ranges, single, Cuts, resting, strayWrite, paidForIt>>

WriteLands(p) ==
  /\ app = "up" /\ p \in Parts(layout) /\ task[p] = "landing"
  /\ file' = file \cup {layout[p].pos}
  /\ strayWrite' = (strayWrite \/ ~Left(p))
  /\ layout' = IF Left(p) THEN [layout EXCEPT ![p].pos = @ + 1] ELSE layout
  /\ task' = [task EXCEPT ![p] = "run"]
  /\ UNCHANGED <<late, app, deaths, saved, taker, room, ranges, single, Cuts, resting, paidForIt>>

\* Its range is written: the task hangs up, also when the server had more to send.
PartEnds(p) ==
  /\ app = "up" /\ p \in Parts(layout) /\ task[p] = "run" /\ ~Left(p)
  /\ task' = [task EXCEPT ![p] = "none"]
  /\ UNCHANGED <<late, app, deaths, layout, saved, file, taker, room, ranges, single, Cuts, resting, strayWrite, paidForIt>>

ConnectionBreaks(p) ==
  /\ app = "up" /\ task[p] = "run"
  /\ task' = [task EXCEPT ![p] = "none"]
  /\ UNCHANGED <<late, app, deaths, layout, saved, file, taker, room, ranges, single, Cuts, resting, strayWrite, paidForIt>>

\* A connection went silent while another one is at work: its task is told to stop,
\* and the part is queued from its written position. The design that ships waits
\* for the task to end first, and a task never ends within a write. The rejected
\* design queues the part at once, with a write still under way.
SilentReplaced(p) ==
  /\ app = "up" /\ p \in Parts(layout) /\ Left(p)
  /\ \E q \in Ids \ {p} : task[q] # "none"
  /\ task[p] = "run" \/ (DESIGN = "requeueBeforeEnd" /\ task[p] = "landing")
  /\ late' = IF task[p] = "landing" THEN late \cup {layout[p].pos} ELSE late
  /\ task' = [task EXCEPT ![p] = "none"]
  /\ UNCHANGED <<app, deaths, layout, saved, file, taker, room, ranges, single, Cuts, resting, strayWrite, paidForIt>>

-----------------------------------------------------------------------------
\* A takeover

\* No part waits and a connection is free: ask for the tail of a running part.
\* The rejected design cuts the layout here, before the server has answered.
TakerAsks(p, mid) ==
  /\ MayAsk /\ ~single /\ taker.part = 0
  /\ Waiting = {} /\ aside = {} /\ Len(layout) < MaxParts
  /\ p \in Parts(layout) /\ task[p] # "none"
  /\ mid > Claimed(p) /\ mid <= layout[p].end
  /\ IF DESIGN = "cutBeforeAnswer"
       THEN /\ layout' = Append([layout EXCEPT ![p].end = mid - 1],
                                [start |-> mid, end |-> layout[p].end, pos |-> mid])
            /\ unasked' = unasked \cup {Len(layout) + 1}
            /\ UNCHANGED taker
       ELSE /\ taker' = [part |-> p, mid |-> mid, end |-> layout[p].end]
            /\ UNCHANGED <<layout, unasked>>
  /\ UNCHANGED <<late, app, deaths, saved, file, task, room, ranges, single, tails, aside, resting, strayWrite, paidForIt>>

\* The server answers with exactly that range. In one step under the layout's
\* lock the tail changes hands, unless the slow part has reached it: then the
\* answer is dropped. The rejected design looks at what is written, not at what
\* is being written.
TakerAnswered ==
  /\ app = "up" /\ taker.part # 0 /\ ranges
  /\ LET p == taker.part
         reached == IF DESIGN = "ignoresClaim" THEN layout[p].pos ELSE Claimed(p)
         n == Len(layout) + 1
     IN IF layout[p].end = taker.end /\ reached <= taker.mid /\ layout[p].start < taker.mid
          THEN /\ layout' = Append([layout EXCEPT ![p].end = taker.mid - 1],
                                   [start |-> taker.mid, end |-> taker.end, pos |-> taker.mid])
               /\ task' = [task EXCEPT ![n] = "run"]
               /\ tails' = tails \cup {n}
          ELSE UNCHANGED <<layout, task, tails>>
  /\ taker' = NoTaker
  /\ UNCHANGED <<late, app, deaths, saved, file, room, ranges, single, unasked, aside, resting, strayWrite, paidForIt>>

\* 429 or 503: as for a part, the count drops to what the server took. When no
\* other connection is open by now, it was still about one more connection if the
\* server went on serving another one after the taker had asked.
TakerRefused ==
  /\ app = "up" /\ taker.part # 0
  /\ taker' = NoTaker
  /\ room' = IF Open = 1 THEN 1 ELSE Open - 1
  /\ \E itself \in BOOLEAN : resting' = ((itself /\ Open = 1) \/ DESIGN = "restForAnyRefusal")
  /\ UNCHANGED <<late, app, deaths, layout, saved, file, task, ranges, single, Cuts, strayWrite, paidForIt>>

\* Any other answer, a broken connection, or no answer in time: nothing changes.
TakerGivesUp ==
  /\ app = "up" /\ taker.part # 0
  /\ taker' = NoTaker
  /\ UNCHANGED <<late, app, deaths, layout, saved, file, task, room, ranges, single, Cuts, resting, strayWrite, paidForIt>>

\* The connection that took a tail broke, and the server gives anything but that
\* range now, for good or only this once. The others go on: the tail waits. So does
\* any other part that is out of tries while they go on.
TailSetAside(p) ==
  /\ MayAsk /\ DESIGN # "tailEndsSplit"
  /\ p \in Waiting /\ ~single /\ ~Alone(p)
  /\ aside' = aside \cup {p}
  /\ UNCHANGED <<late, app, deaths, layout, saved, file, task, taker, room, ranges, single, unasked, tails, resting, strayWrite, paidForIt>>

\* The others are done: ask for the tails again.
AsideAgain ==
  /\ app = "up" /\ aside # {} /\ Open = 0 /\ Waiting = {}
  /\ aside' = {}
  /\ UNCHANGED <<late, app, deaths, layout, saved, file, task, taker, room, ranges, single, unasked, tails, resting, strayWrite, paidForIt>>

-----------------------------------------------------------------------------
\* The run, the person, the server and Android

\* Every 2 s: the layout as it is, then a sync, then the resume file.
Flush ==
  /\ app = "up" /\ saved # layout
  /\ saved' = layout
  /\ UNCHANGED <<late, app, deaths, layout, file, task, taker, room, ranges, single, Cuts, resting, strayWrite, paidForIt>>

\* The network changed and no byte came for a while: every task ends, then the
\* parts start again on new connections.
NetworkChanges ==
  /\ app = "up" /\ Quiet /\ Open > 0
  /\ task' = NoTasks /\ taker' = NoTaker /\ aside' = {}
  /\ UNCHANGED <<late, app, deaths, layout, saved, file, room, ranges, single, unasked, tails, resting, strayWrite, paidForIt>>

ServerStopsRanges ==
  /\ ranges /\ app # "done"
  /\ ranges' = FALSE
  /\ UNCHANGED <<late, app, deaths, layout, saved, file, task, taker, room, single, Cuts, resting, strayWrite, paidForIt>>

\* A pause drops every task and what is known about the server. A write under way
\* still lands, but no position moves for it. The resume file holds the layout of
\* now or of the last flush. Another network does the same and starts a new run at
\* once: a server counts connections per address, and that is another one now.
YouPause ==
  /\ app = "up"
  /\ app' = "paused"
  /\ file' = file \cup Landing
  /\ \E now \in BOOLEAN : saved' = IF now THEN layout ELSE saved
  /\ task' = NoTasks /\ taker' = NoTaker /\ resting' = FALSE
  /\ UNCHANGED <<late, deaths, layout, room, ranges, single, Cuts, strayWrite, paidForIt>>

\* Android closes Maglev: memory goes, and a write under way may have landed.
AndroidKillsMaglev ==
  /\ app \in {"up", "paused"} /\ deaths < MaxDeaths
  /\ app' = "dead" /\ deaths' = deaths + 1
  /\ \E landed \in BOOLEAN : file' = IF landed THEN file \cup Landing ELSE file
  /\ task' = NoTasks /\ taker' = NoTaker /\ resting' = FALSE
  /\ UNCHANGED <<late, layout, saved, room, ranges, single, Cuts, strayWrite, paidForIt>>

\* You resume, or the service restarts: a new run from the resume file.
RunStarts ==
  /\ app \in {"paused", "dead"}
  /\ app' = "up" /\ layout' = saved /\ room' = Conns
  /\ unasked' = {} /\ tails' = {} /\ aside' = {}
  /\ UNCHANGED <<late, deaths, saved, file, task, taker, ranges, single, resting, strayWrite, paidForIt>>

\* Every part is written. A taker still waiting for its answer is dropped.
Finishes ==
  /\ app = "up" /\ \A p \in Parts(layout) : ~Left(p)
  /\ \A p \in Ids : task[p] = "none"
  /\ app' = "done" /\ taker' = NoTaker
  /\ UNCHANGED <<late, deaths, layout, saved, file, task, room, ranges, single, Cuts, resting, strayWrite, paidForIt>>

Done == app = "done" /\ UNCHANGED vars

Next ==
  \/ RoomAgain \/ RestEnds \/ TakerAnswered \/ TakerRefused \/ TakerGivesUp \/ AsideAgain
  \/ Flush \/ NetworkChanges \/ ServerStopsRanges
  \/ YouPause \/ AndroidKillsMaglev \/ RunStarts \/ Finishes \/ Done
  \/ \E p \in Ids :
       \/ PartStarts(p) \/ PartRefused(p) \/ PartAnsweredOddly(p) \/ PartStopsTheRun(p)
       \/ PartClaims(p) \/ WriteLands(p) \/ PartEnds(p) \/ ConnectionBreaks(p)
       \/ TailSetAside(p) \/ SilentReplaced(p)
       \/ \E mid \in Units : TakerAsks(p, mid)

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
\* Rules

\* The parts cover the file once: no unit belongs to two parts, none to nobody.
Tiles(l) == \A u \in Units : Cardinality({p \in Parts(l) : u >= l[p].start /\ u <= l[p].end}) = 1
EveryByteOneOwner == Tiles(layout) /\ Tiles(saved)

\* Nothing is written by a part that does not own it: not by two at once, and
\* not late by a task whose tail was taken.
OwnerWrites ==
  /\ ~strayWrite
  /\ \A p \in Parts(layout) : task[p] = "landing" => layout[p].pos \notin late
  /\ \A p, q \in Parts(layout) :
       p # q /\ task[p] = "landing" /\ task[q] = "landing" => layout[p].pos # layout[q].pos

\* What the layout and the resume file call written is in the file.
NoHoles ==
  \A l \in {layout, saved} : \A p \in Parts(l) : \A u \in Units :
    u >= l[p].start /\ u < l[p].pos => u \in file

\* A takeover never adds a connection past the person's or the server's count.
UnderLimits == Open <= room /\ room <= Conns

\* A takeover the server did not go along with, at once or after a while, never
\* ends the split and never stops the download while another connection is at work
\* or a part waits for one.
FailedTakeoverIsFree == ~paidForIt

\* The server is left alone only when it refused the download itself. While it
\* serves a connection, a refused other one never keeps the next part waiting.
RestsOnlyWhenRefusedAlone == resting => Open = 0

FinishedIsWhole == app = "done" => file = Units
=============================================================================
