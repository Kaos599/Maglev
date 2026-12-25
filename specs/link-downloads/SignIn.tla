------------------------------ MODULE SignIn ------------------------------
(* A download whose site asks for a name and password (HTTP 401), answered with a
   saved password.

   The download waits. The person taps a saved name (Tap) and proves that it is
   them (Unlock), or did so less than five minutes ago (StillOpen). Maglev then
   sends that password to the site once (Answer). When the site takes it, the
   download keeps it in memory and shows it each time the site asks again (Fetch).
   Between any two of these steps the site can change its password, ask for
   another sign-in or stop asking, the person can edit or delete the saved one,
   the download can be paused or removed, and Android can close Maglev.

   A server may send the download on to another address (Fetch with elsewhere).
   Several connections of one download ask the site at the same time. *)

EXTENDS Naturals

CONSTANTS
  DESIGN  \* "askEachTime" (SignIn.cfg), or a rejected one: "triesAgain", "allAtOnce",
          \* "readsAtTap", "followsMoves", "keptInRecord", "answersItself", "bindsLate",
          \* "yesIsProof", "blamesPassword"

VARIABLES
  dl,       \* the download: "waiting" (for a sign-in), "running", "paused", "done", "removed"
  ui,       \* the tap: "none", "opening" (the saved password is being opened, maybe behind the prompt), "sending"
  early,    \* what was read from the store at the tap ("readsAtTap" only)
  opened,   \* the password that was opened, until the site has answered
  held,     \* the password this download shows when its site asks: "none", "old", "new"
  disk,     \* the same, in the saved record
  saved,    \* the saved password: "old", "new" (edited), "gone" (deleted)
  site,     \* the password the site takes
  asks,     \* who asks for this file: "here" (the address and area it is saved for), "other", "nobody"
  session,  \* the five minutes after an unlock are running
  unlocked, \* the person proved that it is them since Maglev was started
  taps,     \* how often the person tapped a name
  wrong,    \* how often a wrong password reached the site
  away,     \* the password reached another address or area
  stale,    \* a password went out that was not the saved one when it was opened
  guessed,  \* the store was told that the password works, though the site had not taken it
  blamed    \* the person was told that the site refused the password, though it had not

vars == <<dl, ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed>>

Passwords == {"none", "old", "new"}
MaxTaps == 3

TypeOK ==
  /\ dl \in {"waiting", "running", "paused", "done", "removed"}
  /\ ui \in {"none", "opening", "sending"}
  /\ early \in Passwords /\ opened \in Passwords /\ held \in Passwords /\ disk \in Passwords
  /\ saved \in {"old", "new", "gone"}
  /\ site \in {"old", "new"}
  /\ asks \in {"here", "other", "nobody"}
  /\ session \in BOOLEAN /\ unlocked \in BOOLEAN
  /\ taps \in 0..MaxTaps
  /\ wrong \in 0..(2 * MaxTaps + 2)
  /\ away \in BOOLEAN /\ stale \in BOOLEAN /\ guessed \in BOOLEAN /\ blamed \in BOOLEAN

(* An unlock for filling in a page may have started the five minutes already. *)
Init ==
  /\ dl = "running" /\ ui = "none"
  /\ early = "none" /\ opened = "none" /\ held = "none" /\ disk = "none"
  /\ saved = "old" /\ site \in {"old", "new"} /\ asks = "here"
  /\ session \in BOOLEAN /\ unlocked = session
  /\ taps = 0 /\ wrong = 0
  /\ away = FALSE /\ stale = FALSE /\ guessed = FALSE /\ blamed = FALSE

(* The person taps a saved name of this address and area. Who asks is looked up again at that moment. *)
Tap ==
  /\ dl = "waiting" /\ ui = "none" /\ saved # "gone" /\ asks = "here" /\ taps < MaxTaps
  /\ ui' = "opening" /\ taps' = taps + 1
  /\ early' = IF DESIGN = "readsAtTap" THEN saved ELSE "none"
  /\ UNCHANGED <<dl, opened, held, disk, saved, site, asks, session, unlocked, wrong, away, stale, guessed, blamed>>

(* The saved password is opened after the unlock, so an edit made meanwhile counts, and a deleted one opens nothing. *)
Open ==
  LET p == IF DESIGN = "readsAtTap" THEN early ELSE saved IN
  /\ early' = "none"
  /\ IF p = "gone"
     THEN ui' = "none" /\ UNCHANGED <<opened, stale>>
     ELSE ui' = "sending" /\ opened' = p /\ stale' = (stale \/ p # saved)

(* The person answers the prompt. Opening the password starts the five minutes. *)
Unlock ==
  /\ ui = "opening" /\ ~session
  /\ Open
  /\ session' = (ui' = "sending") /\ unlocked' = TRUE
  /\ UNCHANGED <<dl, held, disk, saved, site, asks, taps, wrong, away, guessed, blamed>>

(* The five minutes are running: no prompt. *)
StillOpen ==
  /\ ui = "opening" /\ session
  /\ Open
  /\ UNCHANGED <<dl, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, guessed, blamed>>

CloseUnlock ==
  /\ ui = "opening" /\ ~session
  /\ ui' = "none" /\ early' = "none"
  /\ UNCHANGED <<dl, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed>>

SessionEnds ==
  /\ session /\ session' = FALSE
  /\ UNCHANGED <<dl, ui, early, opened, held, disk, saved, site, asks, unlocked, taps, wrong, away, stale, guessed, blamed>>

(* One request, which holds the password only when the site asks for it here. A site that asks nobody any more gives the
   file without a look at the password. The answer is given to the download only while that one still waits. *)
Answer ==
  LET took == asks = "here" /\ opened = site
      refused == asks = "here" /\ opened # site
      goesOn == took \/ asks = "nobody"
      counts == IF DESIGN = "yesIsProof" THEN goesOn ELSE took
      blames == IF DESIGN = "blamesPassword" THEN ~goesOn ELSE refused
  IN
  /\ ui = "sending"
  /\ ui' = "none" /\ opened' = "none"
  /\ wrong' = IF refused THEN wrong + 1 ELSE wrong
  /\ guessed' = (guessed \/ (counts /\ ~took))
  /\ blamed' = (blamed \/ (blames /\ ~refused))
  /\ IF goesOn /\ dl = "waiting"
     THEN dl' = "running" /\ held' = opened
     ELSE dl' = dl /\ held' = IF goesOn /\ DESIGN = "bindsLate" THEN opened ELSE held
  /\ UNCHANGED <<early, disk, saved, site, asks, session, unlocked, taps, away, stale>>

(* The next request of a running download. When the site asks here, it gets the password this download holds, if any. *)
Fetch(elsewhere) ==
  /\ dl = "running"
  /\ IF asks = "nobody"
     THEN UNCHANGED <<dl, held, wrong, away>>
     ELSE IF held = "none"
     THEN /\ IF DESIGN = "answersItself" /\ saved # "gone" /\ asks = "here"
             THEN dl' = "running" /\ held' = saved
             ELSE dl' = "waiting" /\ held' = "none"
          /\ UNCHANGED <<wrong, away>>
     ELSE IF asks = "other"
     THEN /\ dl' = "waiting" /\ held' = "none"
          /\ away' = (away \/ DESIGN = "followsMoves")
          /\ wrong' = wrong
     ELSE IF held = site
     THEN /\ away' = (away \/ (elsewhere /\ DESIGN = "followsMoves"))
          /\ UNCHANGED <<dl, held, wrong>>
     ELSE /\ wrong' = wrong + (IF DESIGN = "allAtOnce" THEN 2 ELSE 1)
          /\ IF DESIGN = "triesAgain" /\ wrong < 2 * MaxTaps
             THEN UNCHANGED <<dl, held>>
             ELSE dl' = "waiting" /\ held' = "none"
          /\ away' = away
  /\ disk' = IF DESIGN = "keptInRecord" THEN held' ELSE "none"
  /\ UNCHANGED <<ui, early, opened, saved, site, asks, session, unlocked, taps, stale, guessed, blamed>>

Pause ==
  /\ dl = "running" /\ dl' = "paused"
  /\ UNCHANGED <<ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed>>

Resume ==
  /\ dl = "paused" /\ dl' = "running"
  /\ UNCHANGED <<ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed>>

End(how) ==
  /\ \/ how = "done" /\ dl = "running" /\ (asks = "nobody" \/ (asks = "here" /\ held = site))
     \/ how = "removed" /\ dl \in {"waiting", "running", "paused"}
  /\ dl' = how /\ held' = "none" /\ disk' = "none"
  /\ UNCHANGED <<ui, early, opened, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed>>

SiteChanges ==
  /\ site = "old" /\ site' = "new"
  /\ UNCHANGED <<dl, ui, early, opened, held, disk, saved, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed>>

(* The sign-in is switched off or on again, moves to another area, or another server answers for this address. *)
AsksChanges(who) ==
  /\ asks # who /\ asks' = who
  /\ UNCHANGED <<dl, ui, early, opened, held, disk, saved, site, session, unlocked, taps, wrong, away, stale, guessed, blamed>>

EditSaved ==
  /\ saved = "old" /\ saved' = "new"
  /\ UNCHANGED <<dl, ui, early, opened, held, disk, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed>>

DeleteSaved ==
  /\ saved # "gone" /\ saved' = "gone"
  /\ UNCHANGED <<dl, ui, early, opened, held, disk, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed>>

(* Android closes Maglev: memory is gone, the saved record comes back. *)
Close ==
  /\ ui' = "none" /\ early' = "none" /\ opened' = "none" /\ held' = disk
  /\ session' = FALSE /\ unlocked' = FALSE
  /\ UNCHANGED <<dl, disk, saved, site, asks, taps, wrong, away, stale, guessed, blamed>>

Next ==
  \/ Tap \/ Unlock \/ StillOpen \/ CloseUnlock \/ SessionEnds \/ Answer
  \/ \E e \in BOOLEAN : Fetch(e)
  \/ Pause \/ Resume \/ End("done") \/ End("removed")
  \/ SiteChanges \/ EditSaved \/ DeleteSaved \/ Close
  \/ \E w \in {"here", "other", "nobody"} : AsksChanges(w)

Spec == Init /\ [][Next]_vars

----------------------------------------------------------------------------
(* Every wrong password that reaches the site had a tap of its own, so Maglev never locks an account by itself. *)
OneTryEachTap == wrong <= taps
(* A download has a password only after a tap and an unlock. *)
Tapped == held # "none" => taps > 0 /\ unlocked
(* It never goes to an address or area other than the one it is saved for. *)
OwnAddress == ~away
(* It is never in the saved record. *)
MemoryOnly == disk = "none"
(* A download that ended, or waits for a sign-in, holds none. *)
DroppedAtEnd == dl \in {"waiting", "done", "removed"} => held = "none"
(* What goes out is what was saved when it was opened. *)
SavedNow == ~stale
(* Only a password the site has taken counts as one that works. The store then erases the one saved before it. *)
WorkedIsProven == ~guessed
(* "The site refused that password" is said only when the site got it and refused it. *)
RefusedWasSent == ~blamed
=============================================================================
