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
     request the download would not have made without the takeover.
   - The network changes, you pause, Android closes Maglev.

   The rules that matter:
   - A byte is only ever written by the part that owns it at that moment, so a
     task whose tail was taken can't write into it afterwards.
   - A takeover that comes to nothing costs nothing: the slow connection still
     has all it had, and a tail the server gives once and then no more waits
     until the other parts are done.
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
  aside,      \* tails the server did not give again: they wait for the other parts to be done
  strayWrite, \* some unit was written by a part that did not own it
  paidForIt   \* a takeover ended the split and its bytes were dropped

vars == <<app, deaths, layout, saved, file, task, taker, room, ranges, single,
          unasked, tails, aside, strayWrite, paidForIt>>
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
  /\ unasked \subseteq Ids /\ tails \subseteq Ids /\ aside \subseteq tails
  /\ strayWrite \in BOOLEAN /\ paidForIt \in BOOLEAN

Init ==
  /\ app = "up" /\ deaths = 0
  /\ layout = Plan /\ saved = Plan /\ file = {}
  /\ task = NoTasks /\ taker = NoTaker
  /\ room = Conns /\ ranges = TRUE /\ single = FALSE
  /\ unasked = {} /\ tails = {} /\ aside = {} /\ strayWrite = FALSE /\ paidForIt = FALSE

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
\* The first unit after what a part has written or is writing right now.
Claimed(p) == IF task[p] = "landing" THEN layout[p].pos + 1 ELSE layout[p].pos

-----------------------------------------------------------------------------
\* A part

PartStarts(p) ==
  /\ app = "up" /\ p \in Waiting /\ Open < room
  /\ ranges \/ single
  /\ task' = [task EXCEPT ![p] = "run"]
  \* One connection to a server without ranges gets the file from the start.
  /\ layout' = IF ranges THEN layout ELSE [layout EXCEPT ![p].pos = 0]
  /\ unasked' = unasked \ {p}
  /\ UNCHANGED <<app, deaths, saved, file, taker, room, ranges, single, tails, aside, strayWrite, paidForIt>>

\* 429 or 503: the part waits, and the count drops to what the server took.
PartRefused(p) ==
  /\ app = "up" /\ p \in Waiting /\ Open < room /\ ~single
  /\ room' = IF Open = 0 THEN 1 ELSE Open
  /\ UNCHANGED <<app, deaths, layout, saved, file, task, taker, ranges, single, Cuts, strayWrite, paidForIt>>

\* Later there is room for one more again.
RoomAgain ==
  /\ app = "up" /\ room < Conns /\ Open = room
  /\ room' = room + 1
  /\ UNCHANGED <<app, deaths, layout, saved, file, task, taker, ranges, single, Cuts, strayWrite, paidForIt>>

\* The units written from the start of the file without a gap.
Prefix == CHOOSE n \in 0..(Last + 1) :
  /\ \A u \in 0..Last : u < n => \E p \in Parts(layout) : u >= layout[p].start /\ u < layout[p].pos
  /\ n <= Last => ~\E p \in Parts(layout) : n >= layout[p].start /\ n < layout[p].pos

\* A part that needs a new request gets anything but its range: every task ends,
\* then one connection goes on from the bytes without a gap. A tail ends the
\* split only when nothing else is left to do. The rejected design treats it
\* like any other part.
PartAnsweredOddly(p) ==
  /\ app = "up" /\ p \in Waiting /\ Open < room /\ ~ranges /\ ~single /\ Quiet
  /\ p \in tails => Alone(p) \/ DESIGN = "tailEndsSplit"
  /\ single' = TRUE
  /\ layout' = <<[start |-> 0, end |-> Last, pos |-> Prefix]>>
  /\ saved' = layout'
  /\ task' = NoTasks /\ taker' = NoTaker
  /\ paidForIt' = (paidForIt \/ p \in unasked \/ (p \in tails /\ ~Alone(p)))
  /\ unasked' = {} /\ tails' = {} /\ aside' = {}
  /\ UNCHANGED <<app, deaths, file, room, ranges, strayWrite>>

\* Before a write, the task claims the bytes under the layout's lock: only what
\* is still its own.
PartClaims(p) ==
  /\ app = "up" /\ p \in Parts(layout) /\ task[p] = "run" /\ Left(p)
  /\ task' = [task EXCEPT ![p] = "landing"]
  /\ UNCHANGED <<app, deaths, layout, saved, file, taker, room, ranges, single, Cuts, strayWrite, paidForIt>>

WriteLands(p) ==
  /\ app = "up" /\ p \in Parts(layout) /\ task[p] = "landing"
  /\ file' = file \cup {layout[p].pos}
  /\ strayWrite' = (strayWrite \/ ~Left(p))
  /\ layout' = IF Left(p) THEN [layout EXCEPT ![p].pos = @ + 1] ELSE layout
  /\ task' = [task EXCEPT ![p] = "run"]
  /\ UNCHANGED <<app, deaths, saved, taker, room, ranges, single, Cuts, paidForIt>>

\* Its range is written: the task hangs up, also when the server had more to send.
PartEnds(p) ==
  /\ app = "up" /\ p \in Parts(layout) /\ task[p] = "run" /\ ~Left(p)
  /\ task' = [task EXCEPT ![p] = "none"]
  /\ UNCHANGED <<app, deaths, layout, saved, file, taker, room, ranges, single, Cuts, strayWrite, paidForIt>>

ConnectionBreaks(p) ==
  /\ app = "up" /\ task[p] = "run"
  /\ task' = [task EXCEPT ![p] = "none"]
  /\ UNCHANGED <<app, deaths, layout, saved, file, taker, room, ranges, single, Cuts, strayWrite, paidForIt>>

-----------------------------------------------------------------------------
\* A takeover

\* No part waits and a connection is free: ask for the tail of a running part.
\* The rejected design cuts the layout here, before the server has answered.
TakerAsks(p, mid) ==
  /\ app = "up" /\ ~single /\ taker.part = 0
  /\ Waiting = {} /\ aside = {} /\ Open < room /\ Len(layout) < MaxParts
  /\ p \in Parts(layout) /\ task[p] # "none"
  /\ mid > Claimed(p) /\ mid <= layout[p].end
  /\ IF DESIGN = "cutBeforeAnswer"
       THEN /\ layout' = Append([layout EXCEPT ![p].end = mid - 1],
                                [start |-> mid, end |-> layout[p].end, pos |-> mid])
            /\ unasked' = unasked \cup {Len(layout) + 1}
            /\ UNCHANGED taker
       ELSE /\ taker' = [part |-> p, mid |-> mid, end |-> layout[p].end]
            /\ UNCHANGED <<layout, unasked>>
  /\ UNCHANGED <<app, deaths, saved, file, task, room, ranges, single, tails, aside, strayWrite, paidForIt>>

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
  /\ UNCHANGED <<app, deaths, saved, file, room, ranges, single, unasked, aside, strayWrite, paidForIt>>

\* 429 or 503: as for a part, the count drops to what the server took.
TakerRefused ==
  /\ app = "up" /\ taker.part # 0
  /\ taker' = NoTaker
  /\ room' = IF Open = 1 THEN 1 ELSE Open - 1
  /\ UNCHANGED <<app, deaths, layout, saved, file, task, ranges, single, Cuts, strayWrite, paidForIt>>

\* Any other answer, a broken connection, or no answer in time: nothing changes.
TakerGivesUp ==
  /\ app = "up" /\ taker.part # 0
  /\ taker' = NoTaker
  /\ UNCHANGED <<app, deaths, layout, saved, file, task, room, ranges, single, Cuts, strayWrite, paidForIt>>

\* The connection that took a tail broke, and the server gives anything but that
\* range now, for good or only this once. The others go on: the tail waits.
TailSetAside(p) ==
  /\ app = "up" /\ DESIGN # "tailEndsSplit"
  /\ p \in Waiting \cap tails /\ Open < room /\ ~single /\ ~Alone(p)
  /\ aside' = aside \cup {p}
  /\ UNCHANGED <<app, deaths, layout, saved, file, task, taker, room, ranges, single, unasked, tails, strayWrite, paidForIt>>

\* The others are done: ask for the tails again.
AsideAgain ==
  /\ app = "up" /\ aside # {} /\ Open = 0 /\ Waiting = {}
  /\ aside' = {}
  /\ UNCHANGED <<app, deaths, layout, saved, file, task, taker, room, ranges, single, unasked, tails, strayWrite, paidForIt>>

\* The last tail is refused as from a link that ran out (401, 403): the download
\* waits for a new link with everything it has. Resuming starts a new run.
TailWaitsForLink(p) ==
  /\ app = "up" /\ p \in Waiting \cap tails /\ ~ranges /\ ~single /\ Alone(p)
  /\ app' = "paused" /\ saved' = layout
  /\ UNCHANGED <<deaths, layout, file, task, taker, room, ranges, single, Cuts, strayWrite, paidForIt>>

-----------------------------------------------------------------------------
\* The run, the person, the server and Android

\* Every 2 s: the layout as it is, then a sync, then the resume file.
Flush ==
  /\ app = "up" /\ saved # layout
  /\ saved' = layout
  /\ UNCHANGED <<app, deaths, layout, file, task, taker, room, ranges, single, Cuts, strayWrite, paidForIt>>

\* The network changed and no byte came for a while: every task ends, then the
\* parts start again on new connections.
NetworkChanges ==
  /\ app = "up" /\ Quiet /\ Open > 0
  /\ task' = NoTasks /\ taker' = NoTaker /\ aside' = {}
  /\ UNCHANGED <<app, deaths, layout, saved, file, room, ranges, single, unasked, tails, strayWrite, paidForIt>>

ServerStopsRanges ==
  /\ ranges /\ app # "done"
  /\ ranges' = FALSE
  /\ UNCHANGED <<app, deaths, layout, saved, file, task, taker, room, single, Cuts, strayWrite, paidForIt>>

\* A pause drops every task. A write under way still lands, but no position
\* moves for it. The resume file holds the layout of now or of the last flush.
YouPause ==
  /\ app = "up"
  /\ app' = "paused"
  /\ file' = file \cup Landing
  /\ \E now \in BOOLEAN : saved' = IF now THEN layout ELSE saved
  /\ task' = NoTasks /\ taker' = NoTaker
  /\ UNCHANGED <<deaths, layout, room, ranges, single, Cuts, strayWrite, paidForIt>>

\* Android closes Maglev: memory goes, and a write under way may have landed.
AndroidKillsMaglev ==
  /\ app \in {"up", "paused"} /\ deaths < MaxDeaths
  /\ app' = "dead" /\ deaths' = deaths + 1
  /\ \E landed \in BOOLEAN : file' = IF landed THEN file \cup Landing ELSE file
  /\ task' = NoTasks /\ taker' = NoTaker
  /\ UNCHANGED <<layout, saved, room, ranges, single, Cuts, strayWrite, paidForIt>>

\* You resume, or the service restarts: a new run from the resume file.
RunStarts ==
  /\ app \in {"paused", "dead"}
  /\ app' = "up" /\ layout' = saved /\ room' = Conns
  /\ unasked' = {} /\ tails' = {} /\ aside' = {}
  /\ UNCHANGED <<deaths, saved, file, task, taker, ranges, single, strayWrite, paidForIt>>

\* Every part is written. A taker still waiting for its answer is dropped.
Finishes ==
  /\ app = "up" /\ \A p \in Parts(layout) : ~Left(p)
  /\ \A p \in Ids : task[p] = "none"
  /\ app' = "done" /\ taker' = NoTaker
  /\ UNCHANGED <<deaths, layout, saved, file, task, room, ranges, single, Cuts, strayWrite, paidForIt>>

Done == app = "done" /\ UNCHANGED vars

Next ==
  \/ RoomAgain \/ TakerAnswered \/ TakerRefused \/ TakerGivesUp \/ AsideAgain
  \/ Flush \/ NetworkChanges \/ ServerStopsRanges
  \/ YouPause \/ AndroidKillsMaglev \/ RunStarts \/ Finishes \/ Done
  \/ \E p \in Ids :
       \/ PartStarts(p) \/ PartRefused(p) \/ PartAnsweredOddly(p)
       \/ PartClaims(p) \/ WriteLands(p) \/ PartEnds(p) \/ ConnectionBreaks(p)
       \/ TailSetAside(p) \/ TailWaitsForLink(p)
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
  /\ \A p, q \in Parts(layout) :
       p # q /\ task[p] = "landing" /\ task[q] = "landing" => layout[p].pos # layout[q].pos

\* What the layout and the resume file call written is in the file.
NoHoles ==
  \A l \in {layout, saved} : \A p \in Parts(l) : \A u \in Units :
    u >= l[p].start /\ u < l[p].pos => u \in file

\* A takeover never adds a connection past the person's or the server's count.
UnderLimits == Open <= room /\ room <= Conns

\* A takeover the server did not go along with, at once or after a while, never
\* ends the split while another connection is at work or a part waits for one.
FailedTakeoverIsFree == ~paidForIt

FinishedIsWhole == app = "done" => file = Units
=============================================================================
