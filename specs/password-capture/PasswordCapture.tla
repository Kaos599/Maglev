-------------------------- MODULE PasswordCapture --------------------------
(* One sign-in or sign-up form, from the first typed letter to the answer in
   the "Save password?" bar. The typed password is in memory only. *)

CONSTANTS
  Checks,         \* TRUE: a private tab, plain http, a site on the never list and text a script typed are left alone
  AsksWhenSent,   \* TRUE: a new password is offered when its form is sent, not when it seems to have worked
  FormBackEnds,   \* TRUE: a sign-in form that comes back, or a page that fails, ends the wait
  ClockStops,     \* TRUE: the two minutes count only while Maglev is on screen
  KeepsAddress,   \* TRUE: a password is saved for the address it was typed on
  ChoiceEnds,     \* TRUE: choosing another app to be in charge closes the question
  LateShowAsks    \* TRUE: Show in the bar asks for the unlock once the form was sent a while ago

VARIABLES
  private, https, never,   \* the tab is private, the page is secure, the site is on the never list
  typed,       \* the person typed the password (or Maglev filled it in after a tap), not a script of the page
  kind,        \* "login", or "new" for a sign-up or change-password form
  charge,      \* who is in charge: "maglev" or "phone"
  front,       \* Maglev is on screen
  stage,       \* "idle", "named" (the name came first), "waiting" (sent, no result yet) or "asked"
  at,          \* the address of the page on screen
  from,        \* the address the password was typed on
  refused,     \* the person was asked although the site had said no
  misplaced,   \* a password was saved for another address than its own
  late,        \* Maglev left the front since the form was sent, or two minutes of real time went by
  peeked,      \* Show gave out the typed password that late without an unlock
  missed       \* a new password was given up without a question, or the time ran out in another app

vars == <<private, https, never, typed, kind, charge, front, stage, at, from, refused, misplaced, late, peeked, missed>>

Addresses == {"site", "other"}

TypeOK ==
  /\ {private, https, never, typed, front, refused, misplaced, late, peeked, missed} \subseteq BOOLEAN
  /\ kind \in {"login", "new"}
  /\ charge \in {"maglev", "phone"}
  /\ stage \in {"idle", "named", "waiting", "asked"}
  /\ at \in Addresses
  /\ from \in Addresses \cup {"none"}

Init ==
  /\ private \in BOOLEAN
  /\ https \in BOOLEAN
  /\ never \in BOOLEAN
  /\ typed \in BOOLEAN
  /\ kind \in {"login", "new"}
  /\ charge = "maglev"
  /\ front = TRUE
  /\ stage = "idle"
  /\ at = "site"
  /\ from = "none"
  /\ refused = FALSE
  /\ misplaced = FALSE
  /\ late = FALSE
  /\ peeked = FALSE
  /\ missed = FALSE

Allowed == ~private /\ https /\ ~never /\ typed /\ charge = "maglev"

\* A site that asks for the name first and the password on the next page.
TypeName ==
  /\ front
  /\ stage = "idle"
  /\ stage' = "named"
  /\ from' = at
  /\ UNCHANGED <<private, https, never, typed, kind, charge, front, at, refused, misplaced, late, peeked, missed>>

Send ==
  /\ front
  /\ stage \in {"idle", "named"}
  /\ from' = at
  /\ stage' = IF Checks /\ ~Allowed THEN "idle"
              ELSE IF kind = "new" /\ AsksWhenSent THEN "asked" ELSE "waiting"
  /\ late' = FALSE
  /\ UNCHANGED <<private, https, never, typed, kind, charge, front, at, refused, misplaced, peeked, missed>>

\* Another page. A kept name belongs to its own address. An open question stays for a page (MovedOn ends it).
Go(a) ==
  /\ front
  /\ a # at
  /\ stage # "waiting"
  /\ at' = a
  /\ stage' = IF stage = "named" THEN "idle" ELSE stage
  /\ UNCHANGED <<private, https, never, typed, kind, charge, front, from, refused, misplaced, late, peeked, missed>>

\* It looks as if the site let the person in. The next page may be at another address.
LetIn(a) ==
  /\ stage = "waiting"
  /\ at' = a
  /\ stage' = "asked"
  /\ UNCHANGED <<private, https, never, typed, kind, charge, front, from, refused, misplaced, late, peeked, missed>>

\* The form came back, or the page failed.
Refuse ==
  /\ stage = "waiting"
  /\ kind = "login"
  /\ stage' = IF FormBackEnds THEN "idle" ELSE "asked"
  /\ refused' = (refused \/ ~FormBackEnds)
  /\ UNCHANGED <<private, https, never, typed, kind, charge, front, at, from, misplaced, late, peeked, missed>>

\* "Password changed", with the form still on the page. It says nothing about failure.
FormStays ==
  /\ stage = "waiting"
  /\ kind = "new"
  /\ stage' = "idle"
  /\ missed' = TRUE
  /\ UNCHANGED <<private, https, never, typed, kind, charge, front, at, from, refused, misplaced, late, peeked>>

Leave ==
  /\ front
  /\ front' = FALSE
  /\ late' = (late \/ stage \in {"waiting", "asked"})
  /\ UNCHANGED <<private, https, never, typed, kind, charge, stage, at, from, refused, misplaced, peeked, missed>>

Return ==
  /\ ~front
  /\ front' = TRUE
  /\ UNCHANGED <<private, https, never, typed, kind, charge, stage, at, from, refused, misplaced, late, peeked, missed>>

TwoMinutes ==
  /\ stage \in {"waiting", "asked"}
  /\ front \/ ~ClockStops
  /\ stage' = "idle"
  /\ missed' = (missed \/ ~front)
  /\ UNCHANGED <<private, https, never, typed, kind, charge, front, at, from, refused, misplaced, late, peeked>>

\* Two minutes of real time. A tap on the bar gives the question its time back, but not this.
GetsLate ==
  /\ stage \in {"waiting", "asked"}
  /\ late' = TRUE
  /\ UNCHANGED <<private, https, never, typed, kind, charge, front, stage, at, from, refused, misplaced, peeked, missed>>

\* Show in the bar. Nothing here for the unlock itself: with it, only the owner gets to see the password.
ShowTyped ==
  /\ stage = "asked"
  /\ front
  /\ peeked' = (peeked \/ (late /\ ~LateShowAsks))
  /\ UNCHANGED <<private, https, never, typed, kind, charge, front, stage, at, from, refused, misplaced, late, missed>>

\* Android closes Maglev, or saved passwords are cleared: everything that waits is dropped.
Drop ==
  /\ stage # "idle"
  /\ stage' = "idle"
  /\ UNCHANGED <<private, https, never, typed, kind, charge, front, at, from, refused, misplaced, late, peeked, missed>>

Save ==
  /\ stage = "asked"
  /\ front
  /\ stage' = "idle"
  /\ misplaced' = (misplaced \/ (~KeepsAddress /\ at # from))
  /\ UNCHANGED <<private, https, never, typed, kind, charge, front, at, from, refused, late, peeked, missed>>

\* Not now, or the second page change after the bar was seen.
MovedOn ==
  /\ stage = "asked"
  /\ front
  /\ stage' = "idle"
  /\ UNCHANGED <<private, https, never, typed, kind, charge, front, at, from, refused, misplaced, late, peeked, missed>>

Never ==
  /\ stage = "asked"
  /\ front
  /\ stage' = "idle"
  /\ never' = TRUE
  /\ UNCHANGED <<private, https, typed, kind, charge, front, at, from, refused, misplaced, late, peeked, missed>>

\* Undo of "Never for this site".
UndoNever ==
  /\ stage = "idle"
  /\ never
  /\ never' = FALSE
  /\ UNCHANGED <<private, https, typed, kind, charge, front, stage, at, from, refused, misplaced, late, peeked, missed>>

Choose ==
  /\ charge' = IF charge = "maglev" THEN "phone" ELSE "maglev"
  /\ stage' = IF ChoiceEnds THEN "idle" ELSE stage
  /\ UNCHANGED <<private, https, never, typed, kind, front, at, from, refused, misplaced, late, peeked, missed>>

Next ==
  \/ TypeName \/ Send
  \/ \E a \in Addresses : Go(a) \/ LetIn(a)
  \/ Refuse \/ FormStays \/ Leave \/ Return \/ TwoMinutes \/ GetsLate \/ ShowTyped \/ Drop
  \/ Save \/ MovedOn \/ Never \/ UndoNever \/ Choose

Spec == Init /\ [][Next]_vars

\* Nobody is asked to save a password the site has just refused.
NotAfterRefusal == ~refused
\* A password is saved for the address it was typed on and for no other.
OwnAddress == ~misplaced
\* No question for a private tab, plain http, a site on the never list, or text a script typed.
OnlyWhereAllowed == stage = "asked" => (~private /\ https /\ ~never /\ typed)
\* Maglev has a question open only while it is in charge.
OneAsks == stage = "asked" => charge = "maglev"
\* A new password is never given up without a question, and time in another app doesn't count.
NothingMissed == ~missed
\* Whoever picks up the phone later doesn't get to read what the owner typed.
TypedStaysHidden == ~peeked
=============================================================================
