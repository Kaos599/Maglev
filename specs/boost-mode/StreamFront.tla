------------------------------ MODULE StreamFront ------------------------------
(* Video streams that download at the same time. Each asks for several segments at
   once and writes them strictly in order. Everything here is over Wi-Fi.

   What moves on its own:
   - A server answers a request, refuses it (429, 503), or its connection breaks.
   - An answered segment is read only while the memory has room for it. Until then
     its request stays open and does nothing.
   - A server may refuse a stream itself: a request with no other one of it open.
   - A stream begins and ends whenever it likes, whatever the others hold.

   Three things are shared, and each can be held by a segment that waits for another
   one. A later segment keeps its memory until the front one of its stream, the next
   to write, is written. The front one may have been refused, and then needs a
   request while later ones hold all the server takes. And all streams use one
   memory, so what one stream holds is missing for the others.

   The rule that matters: the front segment of every stream is always being fetched,
   or something of that same stream that ends by itself is running: another request at
   work (it ends with its body, or the stall rule ends it), the server's Retry-After,
   or the wait before one more request is tried. A request that only waits for memory
   is none of these, and neither is another stream. *)

EXTENDS Naturals, FiniteSets

CONSTANTS
  Streams,     \* how many streams download
  Segs,        \* how many segments each has
  Slots,       \* the requests the setting allows a stream at once
  Memory,      \* what all streams may hold together, in segments of the guessed size
  Big,         \* the segments whose body turns out twice as big as the guess
  MaxTrouble,  \* how many refusals, breaks and stalls one run may see
  DESIGN       \* "shipped", or a rejected design named in its .cfg

VARIABLES
  seg,         \* per stream and segment: "waits" for a request, "again" (its request failed, and
               \* it waits a moment before it is in line again), "asked", "memory" (answered,
               \* waits for memory), "body" (being read), "more" (being read, and the rest waits
               \* for memory), "big" (being read, with room for all of it), "in" (arrived),
               \* "written"
  begun,       \* per stream: its first segment was asked for
  room,        \* per stream: requests its server takes, as far as Maglev knows
  heldBack,    \* per stream: a refusal came, and nothing has arrived since
  resting,     \* per stream: the server refused the stream itself, so nothing asks before
               \* its time is over
  trouble      \* refusals, breaks and stalls so far, of all streams

vars == <<seg, begun, room, heldBack, resting, trouble>>
others == <<begun, room, heldBack, resting>>

Ids == 1..Segs
Names == 1..Streams
In(t, states) == {s \in Ids : seg[t][s] \in states}
\* Requests of a stream that are open. Its server counts each of them.
OpenOnes(t) == In(t, {"asked", "memory", "body", "more", "big"})
Open(t) == Cardinality(OpenOnes(t))
Waiting(t) == In(t, {"waits"})
Done(t) == In(t, {"written"}) = Ids

TypeOK ==
  /\ seg \in [Names -> [Ids -> {"waits", "again", "asked", "memory", "body", "more", "big", "in", "written"}]]
  /\ begun \in [Names -> BOOLEAN]
  /\ room \in [Names -> 1..Slots]
  /\ heldBack \in [Names -> BOOLEAN] /\ resting \in [Names -> BOOLEAN]
  /\ trouble \in 0..MaxTrouble

Init ==
  /\ seg = [t \in Names |-> [s \in Ids |-> "waits"]]
  /\ begun = [t \in Names |-> FALSE]
  /\ room = [t \in Names |-> Slots]
  /\ heldBack = [t \in Names |-> FALSE] /\ resting = [t \in Names |-> FALSE]
  /\ trouble = 0

\* The next to write.
IsFront(t, s) == seg[t][s] # "written" /\ \A k \in Ids : k < s => seg[t][k] = "written"
FrontWaits(t) == \E s \in Ids : IsFront(t, s) /\ seg[t][s] = "waits"

-----------------------------------------------------------------------------
\* The memory

Size(s) == IF s \in Big THEN 2 ELSE 1

\* What a segment holds. One of unstated size counts as the guess until more of it
\* has come.
Holds(t, s) ==
  CASE seg[t][s] \in {"body", "more"} -> 1
    [] seg[t][s] = "big" -> 2
    [] seg[t][s] = "in" -> Size(s)
    [] OTHER -> 0

\* What a segment that is not written yet needs, as far as anybody knows.
Needs(t, s) == IF seg[t][s] = "more" \/ Holds(t, s) = 2 THEN 2 ELSE 1

RECURSIVE Sum(_, _)
Sum(t, S) == IF S = {} THEN 0 ELSE LET s == CHOOSE x \in S : TRUE IN Holds(t, s) + Sum(t, S \ {s})
Held(t) == Sum(t, Ids)
RECURSIVE HeldBy(_)
HeldBy(T) == IF T = {} THEN 0 ELSE LET t == CHOOSE x \in T : TRUE IN Held(t) + HeldBy(T \ {t})
Total == HeldBy(Names)

\* The rejected design gives every stream a memory of its own.
OneForAll == DESIGN # "ownBudgets"

\* The equal share of a stream among those that download now.
Share ==
  IF OneForAll THEN Memory \div Cardinality({t \in Names : begun[t] /\ ~Done(t)}) ELSE Memory

\* The earlier segments a later one has to leave room for. The rejected design forgets
\* one that was refused, so the next one is taken for the front one.
Earlier(t, s) ==
  {k \in Ids : k < s /\ seg[t][k] # "written" /\ (DESIGN = "refusedIsForgotten" => seg[t][k] \notin {"waits", "again"})}

\* A segment may hold n. The front one always may. A later one needs room in the
\* memory of all, and in the share of its stream: there every earlier segment must
\* still find room beside what is held after it.
MayHold(t, s, n) ==
  \/ Earlier(t, s) = {}
  \/ /\ (IF OneForAll THEN Total ELSE Held(t)) - Holds(t, s) + n <= Memory
     /\ \A k \in Earlier(t, s) : Needs(t, k) + Sum(t, {i \in Ids : i > k /\ i # s}) + n <= Share

-----------------------------------------------------------------------------
\* Maglev

Set(t, s, state) == seg' = [seg EXCEPT ![t][s] = state]

\* The rejected design asks for nothing while a failed segment waits for its next try.
CanAsk(t) == DESIGN # "stopsAtAFailure" \/ In(t, {"again"}) = {}

\* A free request goes to the first segment that waits for one.
SegmentAsked(t, s) ==
  /\ ~resting[t] /\ Open(t) < room[t] /\ CanAsk(t)
  /\ s \in Waiting(t) /\ \A k \in Waiting(t) : s <= k
  /\ Set(t, s, "asked")
  /\ begun' = [begun EXCEPT ![t] = TRUE]
  /\ UNCHANGED <<room, heldBack, resting, trouble>>

\* The front segment has no request and none is free: the newest one that only
\* waits for memory gives its place up, with what it held. The rejected design counts
\* it as a request at work and waits for it.
CanMakeWay(t) ==
  DESIGN # "waitersKeepTheirPlace" /\ ~resting[t] /\ FrontWaits(t) /\ Open(t) >= room[t]
MakesWay(t, s) ==
  /\ CanMakeWay(t)
  /\ s \in In(t, {"memory", "more"}) /\ \A k \in In(t, {"memory", "more"}) : k <= s
  /\ Set(t, s, "waits")
  /\ UNCHANGED <<others, trouble>>

MemoryComes(t, s) ==
  /\ \/ seg[t][s] = "memory" /\ MayHold(t, s, 1) /\ Set(t, s, "body")
     \/ seg[t][s] = "more" /\ MayHold(t, s, 2) /\ Set(t, s, "big")
  /\ UNCHANGED <<others, trouble>>

FrontWritten(t, s) ==
  /\ IsFront(t, s) /\ seg[t][s] = "in"
  /\ Set(t, s, "written")
  /\ UNCHANGED <<others, trouble>>

\* One request more than the server took last time, once it has served the stream
\* again and the wait after the refusal is over.
CanTryOneMore(t) == ~resting[t] /\ ~heldBack[t] /\ room[t] < Slots /\ Open(t) = room[t]
OneMore(t) ==
  /\ CanTryOneMore(t) /\ Waiting(t) # {}
  /\ room' = [room EXCEPT ![t] = @ + 1]
  /\ UNCHANGED <<seg, begun, heldBack, resting, trouble>>

\* No byte came for what the track waits for: every request ends and is asked again.
StallRuleEnds(t) ==
  /\ trouble < MaxTrouble /\ OpenOnes(t) # {}
  /\ seg' = [seg EXCEPT ![t] = [s \in Ids |-> IF s \in OpenOnes(t) THEN "waits" ELSE seg[t][s]]]
  /\ trouble' = trouble + 1
  /\ UNCHANGED others

-----------------------------------------------------------------------------
\* The server

ServerAnswers(t, s) ==
  /\ seg[t][s] = "asked"
  /\ Set(t, s, IF MayHold(t, s, 1) THEN "body" ELSE "memory")
  /\ UNCHANGED <<others, trouble>>

\* More of a body than the guess: it needs more memory before it is read on.
BodyIsBigger(t, s) ==
  /\ seg[t][s] = "body" /\ s \in Big
  /\ Set(t, s, IF MayHold(t, s, 2) THEN "big" ELSE "more")
  /\ UNCHANGED <<others, trouble>>

BodyEnds(t, s) ==
  /\ seg[t][s] = (IF s \in Big THEN "big" ELSE "body")
  /\ Set(t, s, "in")
  /\ heldBack' = [heldBack EXCEPT ![t] = FALSE]
  /\ UNCHANGED <<begun, room, resting, trouble>>

\* 429 or 503: the count drops to what the server took. With no other request open
\* it refused the stream itself.
ServerRefuses(t, s) ==
  /\ seg[t][s] = "asked" /\ trouble < MaxTrouble
  /\ Set(t, s, "waits")
  /\ room' = [room EXCEPT ![t] = IF Open(t) = 1 THEN 1 ELSE Open(t) - 1]
  /\ resting' = [resting EXCEPT ![t] = (Open(t) = 1)]
  /\ heldBack' = [heldBack EXCEPT ![t] = TRUE]
  /\ trouble' = trouble + 1
  /\ UNCHANGED begun

RestEnds(t) ==
  /\ resting[t] /\ resting' = [resting EXCEPT ![t] = FALSE]
  /\ UNCHANGED <<seg, begun, room, heldBack, trouble>>

\* Nobody reads a request that waits for memory, so nobody sees that one break. A
\* server error and a segment that is missing for a moment go the same way.
ConnectionBreaks(t, s) ==
  /\ seg[t][s] \in {"asked", "body", "big"} /\ trouble < MaxTrouble
  /\ Set(t, s, "again")
  /\ trouble' = trouble + 1
  /\ UNCHANGED others

\* The moment is over.
BackInLine(t, s) ==
  /\ seg[t][s] = "again" /\ Set(t, s, "waits")
  /\ UNCHANGED <<others, trouble>>

AllDone == \A t \in Names : Done(t)
Finished == AllDone /\ UNCHANGED vars

Next ==
  \/ Finished
  \/ \E t \in Names :
       \/ OneMore(t) \/ StallRuleEnds(t) \/ RestEnds(t)
       \/ \E s \in Ids :
            \/ SegmentAsked(t, s) \/ MakesWay(t, s) \/ MemoryComes(t, s) \/ FrontWritten(t, s)
            \/ ServerAnswers(t, s) \/ BodyIsBigger(t, s) \/ BodyEnds(t, s)
            \/ ServerRefuses(t, s) \/ ConnectionBreaks(t, s) \/ BackInLine(t, s)

Spec == Init /\ [][Next]_vars /\ WF_vars(Next)

-----------------------------------------------------------------------------
\* Rules

\* The front segment of every stream is being fetched or can be asked for now, or
\* something of that stream that ends by itself is running.
FrontGoesOn ==
  \A t \in Names :
    \/ ~FrontWaits(t)
    \/ resting[t]
    \/ Open(t) < room[t]
    \/ CanMakeWay(t) /\ In(t, {"memory", "more"}) # {}
    \/ CanTryOneMore(t)
    \/ In(t, {"asked", "body", "big"}) # {}
    \/ \E s \in In(t, {"memory"}) : MayHold(t, s, 1)
    \/ \E s \in In(t, {"more"}) : MayHold(t, s, 2)

\* A segment that waits for its next try never holds up the ones that could be asked for.
FailureHoldsNobody ==
  \A t \in Names : Waiting(t) # {} /\ ~resting[t] /\ Open(t) < room[t] => CanAsk(t)

\* Never more requests than the setting, nor than the server took.
UnderLimits == \A t \in Names : Open(t) <= room[t] /\ room[t] <= Slots

Largest == IF Big = {} THEN 1 ELSE 2

\* The front segments never wait for memory, so all streams together may pass the
\* limit by one segment each, and never by more.
MemoryBounded == Total <= Memory + Streams * Largest

\* Later segments leave room for the front one, also after it was refused. So one
\* stream passes the limit only by what its front segment has more than the guess.
StreamBounded == \A t \in Names : Held(t) <= Memory + Largest - 1

\* Whatever goes wrong a few times, every stream is written whole in the end.
TracksEnd == <>AllDone
=============================================================================
