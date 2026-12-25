--------------------------- MODULE HiderQuestions ---------------------------
(* The generic hider's questions. In every frame of a tab the hider collects
   the class and id names the page has and asks Maglev which of them a list
   hides, a batch at a time. There is an allowance: so many questions in ten
   seconds, because each one is a lookup in the engine. The page itself (the
   top frame) has one of its own, and all other frames of the tab share a
   second one, so a page full of ad frames can't hold back the hiding on the
   page. A tab never gets more than the two together.

   The chosen design: a question past the allowance is answered with "again".
   The hider puts the names back in line and asks nothing at all until its
   wait is over. The wait is longer than the ten seconds, so the next question
   falls into a new window. A page with many frames gets every name looked up.
   A page that makes names without end gets no more than its allowance, and
   hears "again" at most once in a window for each frame.

   The page, two frames and one question a window are enough: one frame can
   use what the other one needs, and one can be refused again after its wait.
   How many names go in one question, and how often a hider that isn't waiting
   may ask (every 300 ms), are numbers in the code. *)

EXTENDS Naturals

CONSTANTS
  DESIGN,     \* "again" (HiderQuestions.cfg) or a rejected design named by its .cfg
  Hiders,     \* the frames with a hider: "page", and the frames in it
  Allowance,  \* questions answered in one window, for the page and again for its frames
  MaxBatches  \* batches of names one frame ever shows

VARIABLES
  shown,      \* how many batches each frame has shown so far
  line,       \* how many of them still wait for an answer
  lost,       \* ghost: frames with names that will never be asked for again
  used,       \* questions answered in this window, of the page and of its frames
  rest,       \* "no", "this": waiting since this window, or "past": since an earlier one
  refused     \* ghost: how often each frame was refused in this window (2 stands for more)

vars == <<shown, line, lost, used, rest, refused>>

Kinds == {"page", "frames"}
KindOf(h) == IF h = "page" THEN "page" ELSE "frames"

\* "shared" counts all questions of the tab together.
Room(h) ==
  IF DESIGN = "shared" THEN used["page"] + used["frames"] < Allowance
                       ELSE used[KindOf(h)] < Allowance

TypeOK ==
  /\ shown \in [Hiders -> 0..MaxBatches]
  /\ line \in [Hiders -> 0..MaxBatches]
  /\ lost \subseteq Hiders
  /\ used \in [Kinds -> 0..Allowance]
  /\ rest \in [Hiders -> {"no", "this", "past"}]
  /\ refused \in [Hiders -> 0..2]

Init ==
  /\ shown = [h \in Hiders |-> 0]
  /\ line = [h \in Hiders |-> 0]
  /\ lost = {}
  /\ used = [k \in Kinds |-> 0]
  /\ rest = [h \in Hiders |-> "no"]
  /\ refused = [h \in Hiders |-> 0]

\* The page shows elements with names the hider hasn't seen yet.
Show(h) ==
  /\ shown[h] < MaxBatches
  /\ shown' = [shown EXCEPT ![h] = @ + 1]
  /\ line' = [line EXCEPT ![h] = @ + 1]
  /\ UNCHANGED <<lost, used, rest, refused>>

\* The hider asks for a batch, and there is room in this window.
Answered(h) ==
  /\ line[h] > 0
  /\ rest[h] = "no"
  /\ Room(h)
  /\ used' = [used EXCEPT ![KindOf(h)] = @ + 1]
  /\ line' = [line EXCEPT ![h] = @ - 1]
  /\ UNCHANGED <<shown, lost, rest, refused>>

\* The hider asks, and the allowance is spent.
\* again:  the names go back in line and the hider waits. "shared" does the same.
\* drop:   an empty answer. The hider never asks for a name twice, so they are gone.
\* atOnce: the names go back in line, and the hider asks on as if nothing had happened.
Refused(h) ==
  /\ line[h] > 0
  /\ rest[h] = "no"
  /\ ~Room(h)
  /\ refused' = [refused EXCEPT ![h] = IF @ < 2 THEN @ + 1 ELSE @]
  /\ IF DESIGN = "drop"
       THEN /\ line' = [line EXCEPT ![h] = @ - 1]
            /\ lost' = lost \cup {h}
       ELSE UNCHANGED <<line, lost>>
  /\ rest' = IF DESIGN \in {"again", "shared"} THEN [rest EXCEPT ![h] = "this"] ELSE rest
  /\ UNCHANGED <<shown, used>>

\* Ten seconds are over, and a new window begins. Each allowance has its own.
WindowTurns(k) ==
  LET turns == IF DESIGN = "shared" THEN Kinds ELSE {k}
  IN  /\ used[k] > 0
      /\ used' = [j \in Kinds |-> IF j \in turns THEN 0 ELSE used[j]]
      /\ refused' = [h \in Hiders |-> IF KindOf(h) \in turns THEN 0 ELSE refused[h]]
      /\ rest' = [h \in Hiders |-> IF KindOf(h) \in turns /\ rest[h] = "this" THEN "past" ELSE rest[h]]
      /\ UNCHANGED <<shown, line, lost>>

\* A hider's wait ends. It is longer than a window, so never in the one it began in.
WaitOver(h) ==
  /\ rest[h] = "past"
  /\ rest' = [rest EXCEPT ![h] = "no"]
  /\ UNCHANGED <<shown, line, lost, used, refused>>

Asks(h) == Answered(h) \/ Refused(h)

Next ==
  \/ \E k \in Kinds : WindowTurns(k)
  \/ \E h \in Hiders : Show(h) \/ Asks(h) \/ WaitOver(h)

\* Time goes on, and a hider with names in line asks once it may. Nothing makes the page show more.
Spec ==
  /\ Init /\ [][Next]_vars
  /\ \A k \in Kinds : WF_vars(WindowTurns(k))
  /\ \A h \in Hiders : WF_vars(Asks(h)) /\ WF_vars(WaitOver(h))

\* Rules.

\* No name is given up while its frame is there.
NothingLost == lost = {}

\* A frame that was refused stays quiet for the rest of the window, whatever its page does.
RefusedOnce == \A h \in Hiders : refused[h] <= 1

\* The page is refused only when its own questions used an allowance up, never for those of its frames.
PageHasItsOwn == refused["page"] > 0 => used["page"] = Allowance

\* Every name the page shows is looked up in the end, also in the frame that came last.
AllLookedUp == \A h \in Hiders : (line[h] > 0) ~> (line[h] = 0)
=============================================================================
