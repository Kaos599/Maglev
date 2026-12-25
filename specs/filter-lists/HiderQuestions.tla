--------------------------- MODULE HiderQuestions ---------------------------
(* The generic hider's questions. In every frame of a tab the hider collects
   the class and id names the page has and asks Maglev which of them a list
   hides, a batch at a time. All frames of the tab share one allowance: so
   many questions in ten seconds, because each one is a lookup in the engine.

   The chosen design: a question past the allowance is answered with "again".
   The hider puts the names back in line and asks nothing at all until its
   wait is over. The wait is longer than the ten seconds, so the next question
   falls into a new window. A page with many frames gets every name looked up.
   A page that makes names without end gets no more lookups than before, and
   hears "again" at most once in a window for each frame.

   Three frames and one question a window are enough: more than one frame can
   be refused, and one can be refused again after its wait. How many names go
   in one question, and how often a hider that isn't waiting may ask (every
   300 ms), are numbers in the code. *)

EXTENDS Naturals

CONSTANTS
  DESIGN,     \* "again" (HiderQuestions.cfg) or a rejected design named by its .cfg
  Hiders,     \* the frames with a hider
  Allowance,  \* questions answered in one window
  MaxBatches  \* batches of names one frame ever shows

VARIABLES
  shown,      \* how many batches each frame has shown so far
  line,       \* how many of them still wait for an answer
  lost,       \* ghost: frames with names that will never be asked for again
  used,       \* questions answered in this window
  rest,       \* "no", "this": waiting since this window, or "past": since an earlier one
  refused     \* ghost: how often each frame was refused in this window (2 stands for more)

vars == <<shown, line, lost, used, rest, refused>>

TypeOK ==
  /\ shown \in [Hiders -> 0..MaxBatches]
  /\ line \in [Hiders -> 0..MaxBatches]
  /\ lost \subseteq Hiders
  /\ used \in 0..Allowance
  /\ rest \in [Hiders -> {"no", "this", "past"}]
  /\ refused \in [Hiders -> 0..2]

Init ==
  /\ shown = [h \in Hiders |-> 0]
  /\ line = [h \in Hiders |-> 0]
  /\ lost = {}
  /\ used = 0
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
  /\ used < Allowance
  /\ used' = used + 1
  /\ line' = [line EXCEPT ![h] = @ - 1]
  /\ UNCHANGED <<shown, lost, rest, refused>>

\* The hider asks, and the allowance is spent.
\* again:  the names go back in line and the hider waits.
\* drop:   an empty answer. The hider never asks for a name twice, so they are gone.
\* atOnce: the names go back in line, and the hider asks on as if nothing had happened.
Refused(h) ==
  /\ line[h] > 0
  /\ rest[h] = "no"
  /\ used = Allowance
  /\ refused' = [refused EXCEPT ![h] = IF @ < 2 THEN @ + 1 ELSE @]
  /\ IF DESIGN = "drop"
       THEN /\ line' = [line EXCEPT ![h] = @ - 1]
            /\ lost' = lost \cup {h}
       ELSE UNCHANGED <<line, lost>>
  /\ rest' = IF DESIGN = "again" THEN [rest EXCEPT ![h] = "this"] ELSE rest
  /\ UNCHANGED <<shown, used>>

\* Ten seconds are over, and a new window begins.
WindowTurns ==
  /\ used > 0
  /\ used' = 0
  /\ refused' = [h \in Hiders |-> 0]
  /\ rest' = [h \in Hiders |-> IF rest[h] = "this" THEN "past" ELSE rest[h]]
  /\ UNCHANGED <<shown, line, lost>>

\* A hider's wait ends. It is longer than a window, so never in the one it began in.
WaitOver(h) ==
  /\ rest[h] = "past"
  /\ rest' = [rest EXCEPT ![h] = "no"]
  /\ UNCHANGED <<shown, line, lost, used, refused>>

Asks(h) == Answered(h) \/ Refused(h)

Next ==
  \/ WindowTurns
  \/ \E h \in Hiders : Show(h) \/ Asks(h) \/ WaitOver(h)

\* Time goes on, and a hider with names in line asks once it may. Nothing makes the page show more.
Spec == Init /\ [][Next]_vars /\ WF_vars(WindowTurns) /\ \A h \in Hiders : WF_vars(Asks(h)) /\ WF_vars(WaitOver(h))

\* Rules.

\* No name is given up while its frame is there.
NothingLost == lost = {}

\* A frame that was refused stays quiet for the rest of the window, whatever its page does.
RefusedOnce == \A h \in Hiders : refused[h] <= 1

\* Every name the page shows is looked up in the end, also in the frame that came last.
AllLookedUp == \A h \in Hiders : (line[h] > 0) ~> (line[h] = 0)
=============================================================================
