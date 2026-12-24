------------------------------ MODULE ProbeOwner ------------------------------
EXTENDS Naturals, Sequences

CONSTANT Unguarded
VARIABLES started, stale, atClose, done, left, atLeave
vars == <<started, stale, atClose, done, left, atLeave>>

\* Longest round. Each prefix ending at a probe or refresh can also finish early.
\* Entering the header builder and asking for the target cookie are synchronous.
\* Distinct hosts require two more reads, each after the previous promise resolves.
Attempt == <<"targetCookie", "frameCookie", "pageCookie", "probe">>
Round == Attempt \o Attempt \o Attempt \o <<"cookie", "refresh">> \o Attempt
Init == /\ started = 0 /\ stale = FALSE /\ atClose = 0 /\ done = FALSE
        /\ left = FALSE /\ atLeave = 0

\* The previous call may still be awaiting its result when the sheet changes.
Close == /\ ~done /\ ~stale
         /\ stale' = TRUE /\ atClose' = started
         /\ UNCHANGED <<started, done, left, atLeave>>

\* Another page replaces the one the stream came from. The sheet stays open.
Leave == /\ ~done /\ ~left
         /\ left' = TRUE /\ atLeave' = started
         /\ UNCHANGED <<started, stale, atClose, done>>

\* The first attempt answers the tap. Everything after it is Maglev trying again.
MayContinue == \/ ~left
               \/ (started < Len(Attempt) /\ Unguarded # "firstAnswer")
               \/ Unguarded = "departed"

\* Returning from an await and starting the next call share a JS turn.
Start == /\ ~done /\ started < Len(Round)
         /\ ~stale \/ Round[started + 1] = Unguarded
         /\ MayContinue
         /\ started' = started + 1
         /\ UNCHANGED <<stale, atClose, done, left, atLeave>>

Finish == /\ ~done
          /\ \/ stale
             \/ (started > 0 /\ Round[started] \in {"probe", "refresh"})
             \/ ~MayContinue
          /\ done' = TRUE
          /\ UNCHANGED <<started, stale, atClose, left, atLeave>>

Next == Close \/ Leave \/ Start \/ Finish \/ (done /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars

NoNewWork == stale => started = atClose
NoDepartedRetry == left => started <= (IF atLeave > Len(Attempt) THEN atLeave ELSE Len(Attempt))
AnswersTap == (done /\ ~stale) => started >= Len(Attempt)
=============================================================================
