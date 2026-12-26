----------------------------- MODULE DeleteGuard -----------------------------
(* Deleting downloaded files takes two taps: "Delete files", then "Delete 2.9 GB". Both red buttons sit in the same
   place, so the second tap of a quick double tap would land on the second one. The red button therefore ignores a
   finger that comes down in the first half second after the button appears or changes.

   The model takes it that half a second is enough to see a new step. Until then they aim at what was there before. TalkBack and
   switch users move to a button before they press it, so they always aim at what is there. *)
EXTENDS Naturals

CONSTANTS
  Design   \* "guarded" ships; the others are rejected, see the README

Guard == 2 \* half a second, in ticks
Steps == {"ask", "confirm"}

VARIABLES
  sheet,    \* "closed", the step on screen, or "leaving" while it slides out
  next,     \* the step the sheet opens on
  age,      \* ticks since this step came on screen, up to Guard
  reader,   \* TalkBack or a switch is used
  aim,      \* the step the person last saw and aims at, or "none"
  downAim,  \* what the finger on the red button aimed at when it came down, or "up"
  downAge,  \* age when it came down
  asked,    \* the first question was answered since the sheet opened
  blind,    \* files were deleted by a tap that was not aimed at the second step
  dropped   \* a tap aimed at the step on screen was ignored
vars == <<sheet, next, age, reader, aim, downAim, downAge, asked, blind, dropped>>

TypeOK ==
  /\ sheet \in Steps \cup {"closed", "leaving"} /\ next \in Steps
  /\ age \in 0..Guard /\ downAge \in 0..Guard
  /\ aim \in Steps \cup {"none"} /\ downAim \in Steps \cup {"none", "up"}
  /\ reader \in BOOLEAN /\ asked \in BOOLEAN /\ blind \in BOOLEAN /\ dropped \in BOOLEAN

Init ==
  /\ sheet = "closed" /\ next = "ask" /\ age = 0 /\ reader \in BOOLEAN
  /\ aim = "none" /\ downAim = "up" /\ downAge = 0
  /\ asked = FALSE /\ blind = FALSE /\ dropped = FALSE

Open ==
  /\ sheet = "closed" /\ sheet' = next /\ age' = 0 /\ aim' = "none" /\ asked' = FALSE
  /\ UNCHANGED <<next, reader, downAim, downAge, blind, dropped>>

Tick ==
  /\ sheet \in Steps /\ age < Guard /\ age' = age + 1
  /\ aim' = (IF age' = Guard THEN sheet ELSE aim)
  /\ UNCHANGED <<sheet, next, reader, downAim, downAge, asked, blind, dropped>>

\* TalkBack or a switch reaches the button at any time, and says what it is.
ReaderFinds ==
  /\ sheet \in Steps /\ reader /\ aim' = sheet
  /\ UNCHANGED <<sheet, next, age, reader, downAim, downAge, asked, blind, dropped>>

\* A transfer that still downloads grows, so the size in the label changes.
SizeChanges ==
  /\ sheet = "confirm" /\ age' = (IF Design = "byLabel" THEN 0 ELSE age)
  /\ UNCHANGED <<sheet, next, reader, aim, downAim, downAge, asked, blind, dropped>>

FingerDown ==
  /\ sheet # "closed" /\ downAim = "up" /\ (reader => aim = sheet)
  /\ downAim' = aim /\ downAge' = age
  /\ UNCHANGED <<sheet, next, age, reader, aim, asked, blind, dropped>>

Ignored ==
  CASE Design = "noGuard"   -> FALSE
    [] Design = "everyone"  -> downAge < Guard
    [] Design = "atRelease" -> ~reader /\ age < Guard
    [] OTHER                -> ~reader /\ downAge < Guard

FingerUp ==
  /\ downAim # "up" /\ downAim' = "up"
  /\ CASE sheet = "leaving" ->
            /\ next' = (IF Design = "resetsAtClose" THEN "confirm" ELSE next)
            /\ UNCHANGED <<sheet, age, asked, blind, dropped>>
       [] sheet \in Steps /\ Ignored ->
            /\ dropped' = (dropped \/ downAim = sheet)
            /\ UNCHANGED <<sheet, next, age, asked, blind>>
       [] sheet = "ask" /\ ~Ignored ->
            /\ sheet' = "confirm" /\ age' = 0 /\ asked' = TRUE
            /\ UNCHANGED <<next, blind, dropped>>
       [] sheet = "confirm" /\ ~Ignored ->
            /\ sheet' = "leaving" /\ blind' = (blind \/ downAim # "confirm")
            /\ UNCHANGED <<next, age, asked, dropped>>
  /\ UNCHANGED <<reader, aim, downAge>>

\* Cancel, Back, the backdrop, or Keep files (which can be undone).
Leave ==
  /\ sheet \in Steps /\ downAim = "up" /\ sheet' = "leaving"
  /\ UNCHANGED <<next, age, reader, aim, downAim, downAge, asked, blind, dropped>>

\* The sheet is off screen; a finger still on it no longer presses anything.
Gone ==
  /\ sheet = "leaving" /\ sheet' = "closed" /\ downAim' = "up"
  /\ UNCHANGED <<next, age, reader, aim, downAge, asked, blind, dropped>>

Next == Open \/ Tick \/ ReaderFinds \/ SizeChanges \/ FingerDown \/ FingerUp \/ Leave \/ Gone
Spec == Init /\ [][Next]_vars

NoBlindDelete == ~blind
AimedTapWorks == ~dropped
AsksTwice == sheet = "confirm" => asked
=============================================================================
