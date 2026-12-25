------------------------------ MODULE StreamFront ------------------------------
(* A video stream: several segments are asked for at once, and they are written
   strictly in order. Everything here is over Wi-Fi.

   What moves on its own:
   - The server answers a request, refuses it (429, 503), or its connection breaks.
   - An answered segment is read only once the memory has room for all of it. Until
     then its request stays open and does nothing.
   - The server may refuse the stream itself: a request with no other one open.

   Two things are shared, and each can be held by a segment that waits for the
   other one. A later segment keeps its memory until the front one, the next to
   write, is written. The front one may have been refused, and then needs a request
   while later ones hold all the server takes.

   The rule that matters: the front segment is always being fetched, or something
   that ends by itself is running: another request at work (it ends with its body,
   or the stall rule ends it), the server's Retry-After, or the wait before one more
   request is tried. A request that only waits for memory is none of these. *)

EXTENDS Naturals, FiniteSets

CONSTANTS
  Segs,        \* how many segments the track has
  Slots,       \* the requests the setting allows at once
  Memory,      \* how many segments of unknown size fit in memory
  MaxTrouble,  \* how many refusals, breaks and stalls one run may see
  DESIGN       \* "shipped", or a rejected design named in its .cfg

VARIABLES
  seg,         \* per segment: "waits" for a request, "asked", "memory" (answered, waits
               \* for memory), "body" (being read), "in" (arrived), "written"
  room,        \* requests the server takes, as far as Maglev knows
  heldBack,    \* a refusal came, and nothing has arrived since
  resting,     \* the server refused the stream itself: nothing asks before its time is over
  trouble      \* refusals, breaks and stalls so far

vars == <<seg, room, heldBack, resting, trouble>>

Ids == 1..Segs
In(states) == {s \in Ids : seg[s] \in states}
\* Requests that are open. The server counts each of them.
OpenOnes == In({"asked", "memory", "body"})
Open == Cardinality(OpenOnes)
Held == In({"body", "in"})
Waiting == In({"waits"})
Done == In({"written"}) = Ids

TypeOK ==
  /\ seg \in [Ids -> {"waits", "asked", "memory", "body", "in", "written"}]
  /\ room \in 1..Slots
  /\ heldBack \in BOOLEAN /\ resting \in BOOLEAN
  /\ trouble \in 0..MaxTrouble

Init ==
  /\ seg = [s \in Ids |-> "waits"]
  /\ room = Slots /\ heldBack = FALSE /\ resting = FALSE /\ trouble = 0

\* The next to write.
IsFront(s) == seg[s] # "written" /\ \A t \in Ids : t < s => seg[t] = "written"
FrontWaits == \E s \in Ids : IsFront(s) /\ seg[s] = "waits"

\* A segment takes its memory only when every earlier one that was asked for still
\* finds room beside what is held after it. The front one always may.
MayTake(s) ==
  \A k \in Ids :
    k < s /\ k \in (OpenOnes \cup Held) =>
      Cardinality({i \in Held : i > k /\ i # s}) + 2 <= Memory

-----------------------------------------------------------------------------
\* Maglev

\* A free request goes to the first segment that waits for one.
SegmentAsked(s) ==
  /\ ~resting /\ Open < room
  /\ s \in Waiting /\ \A t \in Waiting : s <= t
  /\ seg' = [seg EXCEPT ![s] = "asked"]
  /\ UNCHANGED <<room, heldBack, resting, trouble>>

\* The front segment has no request and none is free: the newest one that only
\* waits for memory gives its place up. The rejected design counts it as a request
\* at work and waits for it.
CanMakeWay == DESIGN # "waitersKeepTheirPlace" /\ ~resting /\ FrontWaits /\ Open >= room
MakesWay(s) ==
  /\ CanMakeWay
  /\ seg[s] = "memory" /\ \A t \in Ids : seg[t] = "memory" => t <= s
  /\ seg' = [seg EXCEPT ![s] = "waits"]
  /\ UNCHANGED <<room, heldBack, resting, trouble>>

MemoryComes(s) ==
  /\ seg[s] = "memory" /\ MayTake(s)
  /\ seg' = [seg EXCEPT ![s] = "body"]
  /\ UNCHANGED <<room, heldBack, resting, trouble>>

FrontWritten(s) ==
  /\ IsFront(s) /\ seg[s] = "in"
  /\ seg' = [seg EXCEPT ![s] = "written"]
  /\ UNCHANGED <<room, heldBack, resting, trouble>>

\* One request more than the server took last time, once it has served the stream
\* again and the wait after the refusal is over.
CanTryOneMore == ~resting /\ ~heldBack /\ room < Slots /\ Open = room
OneMore ==
  /\ CanTryOneMore /\ Waiting # {}
  /\ room' = room + 1
  /\ UNCHANGED <<seg, heldBack, resting, trouble>>

\* No byte came for what the track waits for: every request ends and is asked again.
StallRuleEnds ==
  /\ trouble < MaxTrouble /\ OpenOnes # {}
  /\ seg' = [s \in Ids |-> IF s \in OpenOnes THEN "waits" ELSE seg[s]]
  /\ trouble' = trouble + 1
  /\ UNCHANGED <<room, heldBack, resting>>

-----------------------------------------------------------------------------
\* The server

ServerAnswers(s) ==
  /\ seg[s] = "asked"
  /\ seg' = [seg EXCEPT ![s] = IF MayTake(s) THEN "body" ELSE "memory"]
  /\ UNCHANGED <<room, heldBack, resting, trouble>>

BodyEnds(s) ==
  /\ seg[s] = "body"
  /\ seg' = [seg EXCEPT ![s] = "in"]
  /\ heldBack' = FALSE
  /\ UNCHANGED <<room, resting, trouble>>

\* 429 or 503: the count drops to what the server took. With no other request open
\* it refused the stream itself.
ServerRefuses(s) ==
  /\ seg[s] = "asked" /\ trouble < MaxTrouble
  /\ seg' = [seg EXCEPT ![s] = "waits"]
  /\ room' = IF Open = 1 THEN 1 ELSE Open - 1
  /\ resting' = (Open = 1)
  /\ heldBack' = TRUE
  /\ trouble' = trouble + 1

RestEnds ==
  /\ resting /\ resting' = FALSE
  /\ UNCHANGED <<seg, room, heldBack, trouble>>

\* Nobody reads a request that waits for memory, so nobody sees that one break.
ConnectionBreaks(s) ==
  /\ seg[s] \in {"asked", "body"} /\ trouble < MaxTrouble
  /\ seg' = [seg EXCEPT ![s] = "waits"]
  /\ trouble' = trouble + 1
  /\ UNCHANGED <<room, heldBack, resting>>

Finished == Done /\ UNCHANGED vars

Next ==
  \/ OneMore \/ StallRuleEnds \/ RestEnds \/ Finished
  \/ \E s \in Ids :
       \/ SegmentAsked(s) \/ MakesWay(s) \/ MemoryComes(s) \/ FrontWritten(s)
       \/ ServerAnswers(s) \/ BodyEnds(s) \/ ServerRefuses(s) \/ ConnectionBreaks(s)

Spec == Init /\ [][Next]_vars /\ WF_vars(Next)

-----------------------------------------------------------------------------
\* Rules

\* The front segment is being fetched or can be asked for now, or something that
\* ends by itself is running.
FrontGoesOn ==
  \/ ~FrontWaits
  \/ resting
  \/ Open < room
  \/ CanMakeWay /\ In({"memory"}) # {}
  \/ CanTryOneMore
  \/ In({"asked", "body"}) # {}
  \/ \E s \in In({"memory"}) : MayTake(s)

\* Never more requests than the setting, nor than the server took.
UnderLimits == Open <= room /\ room <= Slots

\* The front segment never waits for memory, so what is held may pass the limit by
\* one segment, and never by more.
MemoryBounded == Cardinality(Held) <= Memory + 1

\* Whatever goes wrong a few times, the whole track is written in the end.
TrackEnds == <>Done
=============================================================================
