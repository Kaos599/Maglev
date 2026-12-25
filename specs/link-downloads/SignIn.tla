------------------------------ MODULE SignIn ------------------------------
(* A download whose site asks for a name and password (HTTP 401), answered with a
   saved password.

   The download waits. The person taps a saved name (Tap) and proves that it is
   them (Unlock); Maglev then sends that password to the site once (Answer). When
   the site takes it, the download keeps it in memory and shows it each time the
   site asks again (Fetch). The site can change its password, the person can edit
   or delete the saved one, the download can be paused or removed, and Android can
   close Maglev, between any two of these steps.

   A server may send the download on to another address (Fetch with elsewhere).
   Several connections of one download ask the site at the same time. *)

EXTENDS Naturals

CONSTANTS
  DESIGN  \* "askEachTime" (SignIn.cfg), or a rejected one: "triesAgain", "allAtOnce",
          \* "readsAtTap", "followsMoves", "keptInRecord", "answersItself", "bindsLate"

VARIABLES
  dl,       \* the download: "waiting" (for a sign-in), "running", "paused", "done", "removed"
  ui,       \* the tap: "none", "unlock" (the prompt is open), "sending"
  early,    \* what was read from the store at the tap ("readsAtTap" only)
  opened,   \* the password the unlock opened, until the site has answered
  held,     \* the password this download shows when its site asks: "none", "old", "new"
  disk,     \* the same, in the saved record
  saved,    \* the saved password: "old", "new" (edited), "gone" (deleted)
  site,     \* the password the site takes
  unlocks,  \* how often the person proved that it is them
  wrong,    \* how often a wrong password reached the site
  away,     \* the password reached another address
  stale     \* a password went out that was not the saved one at the unlock

vars == <<dl, ui, early, opened, held, disk, saved, site, unlocks, wrong, away, stale>>

Passwords == {"none", "old", "new"}
MaxUnlocks == 3

TypeOK ==
  /\ dl \in {"waiting", "running", "paused", "done", "removed"}
  /\ ui \in {"none", "unlock", "sending"}
  /\ early \in Passwords /\ opened \in Passwords /\ held \in Passwords /\ disk \in Passwords
  /\ saved \in {"old", "new", "gone"}
  /\ site \in {"old", "new"}
  /\ unlocks \in 0..MaxUnlocks
  /\ wrong \in 0..(2 * MaxUnlocks + 2)
  /\ away \in BOOLEAN /\ stale \in BOOLEAN

Init ==
  /\ dl = "running" /\ ui = "none"
  /\ early = "none" /\ opened = "none" /\ held = "none" /\ disk = "none"
  /\ saved = "old" /\ site \in {"old", "new"}
  /\ unlocks = 0 /\ wrong = 0 /\ away = FALSE /\ stale = FALSE

(* The person taps a saved name of this address and area. *)
Tap ==
  /\ dl = "waiting" /\ ui = "none" /\ saved # "gone" /\ unlocks < MaxUnlocks
  /\ ui' = "unlock"
  /\ early' = IF DESIGN = "readsAtTap" THEN saved ELSE "none"
  /\ UNCHANGED <<dl, opened, held, disk, saved, site, unlocks, wrong, away, stale>>

(* The saved password is opened after the unlock, so an edit made meanwhile counts, and a deleted one opens nothing. *)
Unlock ==
  /\ ui = "unlock"
  /\ unlocks' = unlocks + 1
  /\ LET p == IF DESIGN = "readsAtTap" THEN early ELSE saved IN
       IF p = "gone"
       THEN ui' = "none" /\ UNCHANGED <<opened, stale>>
       ELSE ui' = "sending" /\ opened' = p /\ stale' = (stale \/ p # saved)
  /\ early' = "none"
  /\ UNCHANGED <<dl, held, disk, saved, site, wrong, away>>

CloseUnlock ==
  /\ ui = "unlock" /\ ui' = "none" /\ early' = "none"
  /\ UNCHANGED <<dl, opened, held, disk, saved, site, unlocks, wrong, away, stale>>

(* One request with the password. It is given to the download only while that one still waits. *)
Answer ==
  /\ ui = "sending"
  /\ ui' = "none" /\ opened' = "none"
  /\ IF opened # site
     THEN wrong' = wrong + 1 /\ UNCHANGED <<dl, held>>
     ELSE /\ wrong' = wrong
          /\ IF dl = "waiting"
             THEN dl' = "running" /\ held' = opened
             ELSE dl' = dl /\ held' = IF DESIGN = "bindsLate" THEN opened ELSE held
  /\ UNCHANGED <<early, disk, saved, site, unlocks, away, stale>>

(* The next request of a running download. The site asks, and gets the password this download holds, if any. *)
Fetch(elsewhere) ==
  /\ dl = "running"
  /\ IF held = "none"
     THEN /\ IF DESIGN = "answersItself" /\ saved # "gone"
             THEN dl' = "running" /\ held' = saved
             ELSE dl' = "waiting" /\ held' = "none"
          /\ UNCHANGED <<wrong, away>>
     ELSE IF held = site
     THEN /\ away' = (away \/ (elsewhere /\ DESIGN = "followsMoves"))
          /\ UNCHANGED <<dl, held, wrong>>
     ELSE /\ wrong' = wrong + (IF DESIGN = "allAtOnce" THEN 2 ELSE 1)
          /\ IF DESIGN = "triesAgain" /\ wrong < 2 * MaxUnlocks
             THEN UNCHANGED <<dl, held>>
             ELSE dl' = "waiting" /\ held' = "none"
          /\ away' = away
  /\ disk' = IF DESIGN = "keptInRecord" THEN held' ELSE "none"
  /\ UNCHANGED <<ui, early, opened, saved, site, unlocks, stale>>

Pause ==
  /\ dl = "running" /\ dl' = "paused"
  /\ UNCHANGED <<ui, early, opened, held, disk, saved, site, unlocks, wrong, away, stale>>

Resume ==
  /\ dl = "paused" /\ dl' = "running"
  /\ UNCHANGED <<ui, early, opened, held, disk, saved, site, unlocks, wrong, away, stale>>

End(how) ==
  /\ \/ how = "done" /\ dl = "running" /\ held = site
     \/ how = "removed" /\ dl \in {"waiting", "running", "paused"}
  /\ dl' = how /\ held' = "none" /\ disk' = "none"
  /\ UNCHANGED <<ui, early, opened, saved, site, unlocks, wrong, away, stale>>

SiteChanges ==
  /\ site = "old" /\ site' = "new"
  /\ UNCHANGED <<dl, ui, early, opened, held, disk, saved, unlocks, wrong, away, stale>>

EditSaved ==
  /\ saved = "old" /\ saved' = "new"
  /\ UNCHANGED <<dl, ui, early, opened, held, disk, site, unlocks, wrong, away, stale>>

DeleteSaved ==
  /\ saved # "gone" /\ saved' = "gone"
  /\ UNCHANGED <<dl, ui, early, opened, held, disk, site, unlocks, wrong, away, stale>>

(* Android closes Maglev: memory is gone, the saved record comes back. *)
Close ==
  /\ ui' = "none" /\ early' = "none" /\ opened' = "none" /\ held' = disk
  /\ UNCHANGED <<dl, disk, saved, site, unlocks, wrong, away, stale>>

Next ==
  \/ Tap \/ Unlock \/ CloseUnlock \/ Answer
  \/ \E e \in BOOLEAN : Fetch(e)
  \/ Pause \/ Resume \/ End("done") \/ End("removed")
  \/ SiteChanges \/ EditSaved \/ DeleteSaved \/ Close

Spec == Init /\ [][Next]_vars

----------------------------------------------------------------------------
(* Every wrong password that reaches the site was one tap and one unlock, so no account gets locked by Maglev. *)
OneTryEachUnlock == wrong <= unlocks
(* A download has a password only after the person unlocked it. *)
Tapped == held # "none" => unlocks > 0
(* It never goes to an address other than the one it is saved for. *)
OwnAddress == ~away
(* It is never in the saved record. *)
MemoryOnly == disk = "none"
(* A download that ended, or waits for a sign-in, holds none. *)
DroppedAtEnd == dl \in {"waiting", "done", "removed"} => held = "none"
(* What goes out is what was saved at the unlock. *)
SavedNow == ~stale
=============================================================================
