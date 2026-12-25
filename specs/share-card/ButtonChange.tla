---------------------------- MODULE ButtonChange ----------------------------
(* The main button of the share card sits in one place, at the bottom right, and what it does can change there. You can
   tap Download before the card knows the file. When the check ends, the same place says Free up space (the phone is
   nearly full) or Open in Maglev (you already have it). A finger on its way to Download would press the new button.
   So a button ignores a finger that comes down in the first half second after it took the place of another one.

   The card draws its buttons again when they change. A finger that is on the old button then lets go of it and presses
   nothing. The model takes it that half a second is enough to see the new button. TalkBack and switch users move to a
   button before they press it, so they always aim at what is there. *)
EXTENDS Naturals

CONSTANTS
  Design   \* "guarded" ships; the others are rejected, see the README

Guard == 2 \* half a second, in ticks
Buttons == {"download", "freeUp", "open"}

VARIABLES
  button,   \* what the main button does, or "gone" once a press closed the card
  age,      \* ticks since it took its place, up to Guard
  reader,   \* TalkBack or a switch is used
  aim,      \* the button the person last saw there
  downAim,  \* what the finger on it aimed at when it came down, or "up"
  early,    \* that finger came down in the first half second
  blind,    \* a press did something else than the person aimed at
  dropped   \* a press aimed at the button on screen was ignored
vars == <<button, age, reader, aim, downAim, early, blind, dropped>>

TypeOK ==
  /\ button \in Buttons \cup {"gone"} /\ age \in 0..Guard
  /\ aim \in Buttons /\ downAim \in Buttons \cup {"up"}
  /\ reader \in BOOLEAN /\ early \in BOOLEAN /\ blind \in BOOLEAN /\ dropped \in BOOLEAN

Init ==
  /\ button = "download" /\ age = Guard /\ reader \in BOOLEAN /\ aim = "download"
  /\ downAim = "up" /\ early = FALSE /\ blind = FALSE /\ dropped = FALSE

\* The duplicate and space checks end. The card is drawn again, so a finger on the old button is let go.
CheckEnds(b) ==
  /\ button = "download" /\ button' = b /\ age' = 0 /\ downAim' = "up"
  /\ UNCHANGED <<reader, aim, early, blind, dropped>>

Tick ==
  /\ button # "gone" /\ age < Guard /\ age' = age + 1
  /\ aim' = (IF age' = Guard THEN button ELSE aim)
  /\ UNCHANGED <<button, reader, downAim, early, blind, dropped>>

\* TalkBack or a switch reaches the button at any time, and says what it is.
ReaderFinds ==
  /\ button # "gone" /\ reader /\ aim' = button
  /\ UNCHANGED <<button, age, reader, downAim, early, blind, dropped>>

FingerDown ==
  /\ button # "gone" /\ downAim = "up" /\ (reader => aim = button)
  /\ downAim' = aim /\ early' = (age < Guard)
  /\ UNCHANGED <<button, age, reader, aim, blind, dropped>>

Ignored ==
  CASE Design = "noGuard"  -> FALSE
    [] Design = "everyone" -> early
    [] OTHER               -> early /\ ~reader

FingerUp ==
  /\ downAim # "up" /\ downAim' = "up"
  /\ IF Ignored
       THEN dropped' = (dropped \/ downAim = button) /\ UNCHANGED <<button, blind>>
       ELSE blind' = (blind \/ downAim # button) /\ button' = "gone" /\ UNCHANGED dropped
  /\ UNCHANGED <<age, reader, aim, early>>

\* The card is gone. Nothing more happens.
Done == button = "gone" /\ UNCHANGED vars

Next ==
  \/ \E b \in {"freeUp", "open"} : CheckEnds(b)
  \/ Tick \/ ReaderFinds \/ FingerDown \/ FingerUp \/ Done
Spec == Init /\ [][Next]_vars

NoBlindPress == ~blind
AimedTapWorks == ~dropped
=============================================================================
