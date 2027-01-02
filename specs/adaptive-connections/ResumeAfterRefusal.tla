--------------------- MODULE ResumeAfterRefusal ---------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES run, held, alone, left, open, served, time, early
vars == <<run, held, alone, left, open, served, time, early>>
End == 2
Min(a, b) == IF a < b THEN a ELSE b
Max(a, b) == IF a > b THEN a ELSE b

\* One connection is open and two ranges beside the refused one are unfinished.
\* held is what the driver noted, alone is the truth: nothing arrived since the last refusal.
Init == /\ run = "on" /\ held = "none" /\ alone = FALSE
        /\ left = 2 /\ open = 1 /\ served = 0 /\ time = 0 /\ early = FALSE

\* One connection more is refused beside the open ones. The server names a delay, over at End.
Refuse == /\ run = "on" /\ held = "none"
          /\ held' = "itself" /\ alone' = TRUE /\ served' = open
          /\ UNCHANGED <<run, left, open, time, early>>
\* Another connection still brings bytes, so the refusal was about the extra one.
Bytes == /\ run = "on" /\ held # "none" /\ open > 0
         /\ held' = "extra" /\ alone' = FALSE
         /\ UNCHANGED <<run, left, open, served, time, early>>
\* The server turns away the connections it had served as well.
RefuseRest == /\ run = "on" /\ held # "none" /\ open > 0 /\ time < End
              /\ held' = "itself" /\ alone' = TRUE /\ open' = 0
              /\ UNCHANGED <<run, left, served, time, early>>
Finish == /\ run = "on" /\ open > 0 /\ ~alone
          /\ left' = left - 1 /\ open' = Min(open, left - 1)
          /\ UNCHANGED <<run, held, alone, served, time, early>>
Pause == /\ run \in {"on", "waiting", "single"} /\ run' = "paused" /\ open' = 0
         /\ UNCHANGED <<held, alone, left, served, time, early>>

Waits == /\ time < End
         /\ \/ held = "itself" /\ Design # "forget"
            \/ held = "extra" /\ Design = "whole"
\* A request refused in the same burst was not served. "burst" counts it as an open connection.
Noted == IF Design = "burst" THEN served + 1 ELSE served
Slots == IF held # "none" /\ time < End /\ Design # "uncapped" THEN Max(Noted, 1) ELSE 2
Carry == IF held = "none" THEN "none" ELSE IF Design = "recount" THEN "itself" ELSE "extra"
Begin == /\ run' = "on" /\ open' = Min(left, Slots) /\ held' = Carry
         /\ early' = (early \/ (alone /\ time < End /\ left > 0))
         /\ UNCHANGED <<alone, left, served, time>>
Resume == /\ run = "paused"
          /\ IF Waits THEN run' = "waiting" /\ UNCHANGED <<held, alone, left, open, served, time, early>>
                      ELSE Begin
WaitOver == run = "waiting" /\ time >= End /\ Begin
\* The saved ranges cannot be used again. One connection asks for all that is left, the refused range too.
Single == /\ run = "paused" /\ held # "none"
          /\ IF time < End /\ Design # "single"
             THEN run' = "single" /\ UNCHANGED early
             ELSE run' = "done" /\ early' = (early \/ time < End)
          /\ UNCHANGED <<held, alone, left, open, served, time>>
SingleOver == /\ run = "single" /\ time >= End /\ run' = "done"
              /\ UNCHANGED <<held, alone, left, open, served, time, early>>
\* The refused range itself is asked for again. The model ends there.
AskRefused == /\ run = "on" /\ held # "none" /\ (time >= End \/ Design = "loose")
              /\ run' = "done" /\ early' = (early \/ time < End)
              /\ UNCHANGED <<held, alone, left, open, served, time>>
Tick == /\ held # "none" /\ time < End /\ time' = time + 1
        /\ UNCHANGED <<run, held, alone, left, open, served, early>>
Done == run = "done" /\ UNCHANGED vars
Next == Refuse \/ Bytes \/ RefuseRest \/ Finish \/ Pause \/ Resume \/ WaitOver \/ Single \/ SingleOver \/ AskRefused \/ Tick \/ Done
Spec == Init /\ [][Next]_vars

\* Only a download that was refused itself stands still after a resume.
FlowsAtOnce == run = "waiting" => alone
\* Neither the refused range nor a download refused itself is asked for too early.
Deadline == ~early
\* Until the delay is over, no more connections open than the server served.
UnderCap == run = "on" /\ held # "none" /\ time < End => open <= Max(served, 1)
=====================================================================
