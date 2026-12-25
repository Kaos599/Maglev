---------------------------- MODULE PasswordFill ----------------------------
(* Filling in one saved sign-in of the address "site". Between the tap and the
   password comes Android's unlock, and the page can change meanwhile. *)

CONSTANTS
  ChecksPage,       \* TRUE: after the unlock, only the document and box that were tapped get the password
  NamesBoth,        \* TRUE: another address needs a yes to a question that names both
  KeepsFramesOut,   \* TRUE: a box in a frame of another address gets nothing
  PromptKeepsPage   \* TRUE: the unlock doesn't count as leaving the page

Boxes == {"own", "frame"}   \* a box of the page itself, or of a frame from another address

VARIABLES
  addr,      \* the address of the page on screen: "site" or "other"
  box,       \* the box with the focus: "none", "own" or "frame"
  tapped,    \* the box that had it at the tap
  sameDoc,   \* the document on screen is the one that was tapped. Another load of the same address is another document
  phase,     \* "idle", "asking" (the question with both addresses), "unlocking" or "ready" (unlocked)
  yes,       \* the person said yes to that question
  moved,     \* ghost: the page or the box changed since the tap
  wrongPage, foreign, framed, wasted   \* something went wrong: see the rules

vars == <<addr, box, tapped, sameDoc, phase, yes, moved, wrongPage, foreign, framed, wasted>>

TypeOK ==
  /\ addr \in {"site", "other"}
  /\ {box, tapped} \subseteq (Boxes \cup {"none"})
  /\ phase \in {"idle", "asking", "unlocking", "ready"}
  /\ {sameDoc, yes, moved, wrongPage, foreign, framed, wasted} \subseteq BOOLEAN

Init ==
  /\ addr = "site"
  /\ box = "none"
  /\ tapped = "none"
  /\ sameDoc = TRUE
  /\ phase = "idle"
  /\ yes = FALSE
  /\ moved = FALSE
  /\ wrongPage = FALSE
  /\ foreign = FALSE
  /\ framed = FALSE
  /\ wasted = FALSE

Focus(b) ==
  /\ b # box
  /\ box' = b
  /\ moved' = (phase # "idle")
  /\ UNCHANGED <<addr, tapped, sameDoc, phase, yes, wrongPage, foreign, framed, wasted>>

\* The person taps a name above the keyboard.
Tap ==
  /\ phase = "idle"
  /\ box # "none"
  /\ box = "own" \/ ~KeepsFramesOut
  /\ tapped' = box
  /\ sameDoc' = TRUE
  /\ yes' = FALSE
  /\ moved' = FALSE
  /\ phase' = IF addr = "site" \/ ~NamesBoth THEN "unlocking" ELSE "asking"
  /\ box' = IF PromptKeepsPage THEN box ELSE "none"
  /\ UNCHANGED <<addr, wrongPage, foreign, framed, wasted>>

SayYes ==
  /\ phase = "asking"
  /\ phase' = "unlocking"
  /\ yes' = TRUE
  /\ UNCHANGED <<addr, box, tapped, sameDoc, moved, wrongPage, foreign, framed, wasted>>

Cancel ==
  /\ phase \in {"asking", "unlocking"}
  /\ phase' = "idle"
  /\ UNCHANGED <<addr, box, tapped, sameDoc, yes, moved, wrongPage, foreign, framed, wasted>>

\* A reload, a redirect, another tab or a page that died.
Load(a) ==
  /\ addr' = a
  /\ box' = "none"
  /\ sameDoc' = FALSE
  /\ moved' = (phase # "idle")
  /\ UNCHANGED <<tapped, phase, yes, wrongPage, foreign, framed, wasted>>

Unlocked ==
  /\ phase = "unlocking"
  /\ phase' = "ready"
  /\ UNCHANGED <<addr, box, tapped, sameDoc, yes, moved, wrongPage, foreign, framed, wasted>>

Same == sameDoc /\ box = tapped

Drop ==
  /\ phase = "ready"
  /\ ChecksPage
  /\ ~Same
  /\ phase' = "idle"
  /\ wasted' = (wasted \/ ~moved)
  /\ UNCHANGED <<addr, box, tapped, sameDoc, yes, moved, wrongPage, foreign, framed>>

Fill ==
  /\ phase = "ready"
  /\ box # "none"
  /\ Same \/ ~ChecksPage
  /\ phase' = "idle"
  /\ wrongPage' = (wrongPage \/ ~Same)
  /\ foreign' = (foreign \/ (addr # "site" /\ ~yes))
  /\ framed' = (framed \/ box = "frame")
  /\ UNCHANGED <<addr, box, tapped, sameDoc, yes, moved, wasted>>

Next ==
  \/ \E b \in Boxes : Focus(b)
  \/ Tap \/ SayYes \/ Cancel \/ Unlocked \/ Drop \/ Fill
  \/ \E a \in {"site", "other"} : Load(a)

Spec == Init /\ [][Next]_vars

\* The password goes to the document and box that were tapped, or nowhere.
SamePage == ~wrongPage
\* Another address gets it only after a yes that named it.
NamedFirst == ~foreign
\* A frame of another address never gets it.
NoFrames == ~framed
\* When nothing on the page changed, the unlock ends in a fill.
PromptIsNotLeaving == ~wasted
=============================================================================
