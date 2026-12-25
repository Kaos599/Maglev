--------------------------- MODULE PasswordShown ---------------------------
(* A password that can be read on screen: a saved one after the unlock, or one
   that is being typed with the eye open. It has to go when Maglev's window
   loses the focus, since the recent apps of newer Android versions keep
   Maglev running in its card. The page hears of the focus a moment later, and
   the unlock takes the focus as well. *)

EXTENDS Naturals, Sequences

CONSTANTS
  HearsOwnWindow, \* FALSE: only the main window tells about its focus, so a box in a window of its own hears nothing
  WaitsForFocus,  \* FALSE: a password that arrives is shown, whatever the window did while it was on its way
  UnlockIsLeave   \* TRUE: a focus lost to the unlock ends the question like any other

VARIABLES
  focus,  \* the window with the password has the focus
  news,   \* what happened to the focus and the page hasn't heard yet, oldest first
  heard,  \* the focus as the page last heard of it
  ask,    \* a saved password: "no", "unlock" (the phone asks), "reading" (unlocked) or "ready" (it is there and waits)
  shown,  \* a password can be read
  left,   \* the person went somewhere else since they asked
  lost    \* a password was dropped although the person never left

vars == <<focus, news, heard, ask, shown, left, lost>>

TypeOK ==
  /\ focus \in BOOLEAN
  /\ news \in Seq(BOOLEAN) /\ Len(news) <= 2
  /\ heard \in BOOLEAN
  /\ ask \in {"no", "unlock", "reading", "ready"}
  /\ shown \in BOOLEAN
  /\ left \in BOOLEAN
  /\ lost \in BOOLEAN

Init ==
  /\ focus = TRUE
  /\ news = <<>>
  /\ heard = TRUE
  /\ ask = "no"
  /\ shown = FALSE
  /\ left = FALSE
  /\ lost = FALSE

FocusIs(on) ==
  /\ Len(news) < 2
  /\ focus' = on
  /\ news' = IF HearsOwnWindow THEN Append(news, on) ELSE news

\* The eye of a box: what is typed can be read at once.
YouOpenTheEye ==
  /\ focus /\ ask = "no" /\ ~shown
  /\ shown' = TRUE
  /\ left' = FALSE
  /\ UNCHANGED <<focus, news, heard, ask, lost>>

\* Show, for a saved password. The phone's unlock takes the focus.
YouAsk ==
  /\ focus /\ ask = "no" /\ ~shown
  /\ news = <<>>
  /\ FocusIs(FALSE)
  /\ ask' = "unlock"
  /\ left' = FALSE
  /\ UNCHANGED <<heard, shown, lost>>

\* An unlock takes a person longer than the news of the focus takes to reach the page.
YouUnlock ==
  /\ ask = "unlock" /\ news = <<>>
  /\ ask' = "reading"
  /\ UNCHANGED <<focus, news, heard, shown, left, lost>>

YouCancel ==
  /\ ask = "unlock"
  /\ ask' = "no"
  /\ UNCHANGED <<focus, news, heard, shown, left, lost>>

\* The unlock is gone, or the person is back from the recent apps.
FocusComesBack ==
  /\ ~focus /\ ask # "unlock"
  /\ FocusIs(TRUE)
  /\ UNCHANGED <<heard, ask, shown, left, lost>>

\* The recent apps, or another window over this one.
YouLeave ==
  /\ focus
  /\ FocusIs(FALSE)
  /\ left' = TRUE
  /\ UNCHANGED <<heard, ask, shown, lost>>

\* The same before the focus came back from the unlock: there is no focus to lose, so nothing tells of it.
YouLeaveEarly ==
  /\ ~focus /\ ask \in {"reading", "ready"} /\ ~left
  /\ left' = TRUE
  /\ UNCHANGED <<focus, news, heard, ask, shown, lost>>

PasswordArrives ==
  /\ ask = "reading"
  /\ IF heard \/ ~WaitsForFocus
       THEN ask' = "no" /\ shown' = TRUE
       ELSE ask' = "ready" /\ UNCHANGED shown
  /\ UNCHANGED <<focus, news, heard, left, lost>>

\* A password that waited is shown, or dropped when the focus took too long. Only a person who left takes that long.
PageHears ==
  /\ news # <<>>
  /\ heard' = Head(news)
  /\ news' = Tail(news)
  /\ CASE Head(news) /\ ask = "ready" -> ask' = "no" /\ shown' \in {TRUE, ~left} /\ UNCHANGED lost
       [] ~Head(news) /\ ask = "no" -> shown' = FALSE /\ UNCHANGED <<ask, lost>>
       [] ~Head(news) /\ ask # "no" /\ UnlockIsLeave -> ask' = "no" /\ lost' = (lost \/ ~left) /\ UNCHANGED shown
       [] OTHER -> UNCHANGED <<ask, shown, lost>>
  /\ UNCHANGED <<focus, left>>

YouHide ==
  /\ shown
  /\ shown' = FALSE
  /\ UNCHANGED <<focus, news, heard, ask, left, lost>>

Next ==
  \/ YouOpenTheEye
  \/ YouAsk
  \/ YouUnlock
  \/ YouCancel
  \/ FocusComesBack
  \/ YouLeave
  \/ YouLeaveEarly
  \/ PasswordArrives
  \/ PageHears
  \/ YouHide

Spec == Init /\ [][Next]_vars

\* Once the page has heard everything, a password can be read only in a window that has the focus.
ShownOnlyInFront == news = <<>> /\ shown => focus

\* The unlock itself never costs a person the password they asked for.
UnlockLosesNothing == ~lost

\* A password that is there doesn't wait any longer once the page knows that the focus is back.
NoWaitInFront == ask = "ready" /\ news = <<>> => ~focus
=============================================================================
