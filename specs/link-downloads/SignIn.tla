------------------------------ MODULE SignIn ------------------------------
(* A download whose site asks for a name and password (HTTP 401), answered with a
   saved password.

   The download waits. The person taps a saved name (Tap) and proves that it is
   them (Unlock), or did so less than five minutes ago (StillOpen). Maglev then
   sends that password to the site once (Answer). When the site takes it, the
   download keeps it in memory and shows it each time the site asks again (Fetch).
   Between any two of these steps the site can change its password, ask for
   another sign-in, stop asking, put a check for a person in front or be too busy
   to answer, the person can edit or delete the saved one, the download can be
   paused or removed, and Android can close Maglev.

   A server may send the download on to another address (Fetch with elsewhere).
   Several connections of one download ask the site at the same time. *)

EXTENDS Naturals

CONSTANTS
  DESIGN  \* "askEachTime" (SignIn.cfg), or a rejected one: "triesAgain", "allAtOnce",
          \* "readsAtTap", "followsMoves", "keptInRecord", "answersItself", "bindsLate",
          \* "yesIsProof", "blamesPassword", "answersCheck", "keepsSaying", "marksAll", "forgetsBusy",
          \* "checkEndsRun", "pasteForgets"

VARIABLES
  dl,       \* the download: "waiting" (for a sign-in), "check" (for you, on the site's page), "running", "paused", "done", "removed"
  ui,       \* the tap: "none", "opening" (the saved password is being opened, maybe behind the prompt), "sending"
  early,    \* what was read from the store at the tap ("readsAtTap" only)
  opened,   \* the password that was opened, until the site has answered
  held,     \* the password this download shows when its site asks: "none", "old", "new"
  disk,     \* the same, in the saved record
  saved,    \* the saved password: "old", "new" (edited), "gone" (deleted)
  site,     \* the password the site takes
  asks,     \* who asks for this file: "here" (the address and area it is saved for), "other", "nobody", "check" (a check
            \* that a person is there, also one that names the area of the sign-in), "busy" (the site answers nobody)
  session,  \* the five minutes after an unlock are running
  unlocked, \* the person proved that it is them since Maglev was started
  taps,     \* how often the person tapped a name
  wrong,    \* how often a wrong password reached the site
  away,     \* the password reached another address or area
  stale,    \* a password went out that was not the saved one when it was opened
  guessed,  \* the store was told that the password works, though the site had not taken it
  blamed,   \* the person was told that the site refused the password, though it had not
  alone,    \* the site was busy, and the time it wants to be left alone still runs
  hurried,  \* the site was asked before that time was over
  toCheck,  \* the password went to a check
  unsaid,   \* the site answered with a check that the person can pass for this download, and it still says that it wants a sign-in
  opens,    \* the browser's session can go with this download, so the site's page is a way on. Not for one from a private
            \* tab, nor for a link with a user name of its own
  barred    \* a download that has no way past a check lost its sign-in to one, though it waited for it or ran with a
            \* password, or didn't take it back when its own link, given again, met the sign-in

met == <<alone, hurried, toCheck, unsaid, opens, barred>>
vars == <<dl, ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, met>>

Passwords == {"none", "old", "new"}
MaxTaps == 3
Askers == {"here", "other", "nobody", "check", "busy"}

TypeOK ==
  /\ dl \in {"waiting", "check", "running", "paused", "done", "removed"}
  /\ ui \in {"none", "opening", "sending"}
  /\ early \in Passwords /\ opened \in Passwords /\ held \in Passwords /\ disk \in Passwords
  /\ saved \in {"old", "new", "gone"}
  /\ site \in {"old", "new"}
  /\ asks \in Askers
  /\ session \in BOOLEAN /\ unlocked \in BOOLEAN
  /\ taps \in 0..MaxTaps
  /\ wrong \in 0..(2 * MaxTaps + 2)
  /\ away \in BOOLEAN /\ stale \in BOOLEAN /\ guessed \in BOOLEAN /\ blamed \in BOOLEAN
  /\ alone \in BOOLEAN /\ hurried \in BOOLEAN /\ toCheck \in BOOLEAN /\ unsaid \in BOOLEAN
  /\ opens \in BOOLEAN /\ barred \in BOOLEAN

(* An unlock for filling in a page may have started the five minutes already. *)
Init ==
  /\ dl = "running" /\ ui = "none"
  /\ early = "none" /\ opened = "none" /\ held = "none" /\ disk = "none"
  /\ saved = "old" /\ site \in {"old", "new"} /\ asks = "here"
  /\ session \in BOOLEAN /\ unlocked = session
  /\ taps = 0 /\ wrong = 0
  /\ away = FALSE /\ stale = FALSE /\ guessed = FALSE /\ blamed = FALSE
  /\ alone = FALSE /\ hurried = FALSE /\ toCheck = FALSE /\ unsaid = FALSE
  /\ opens \in BOOLEAN /\ barred = FALSE

(* A busy site is asked nothing before its time is over, also when the person taps. *)
MayAsk == ~alone \/ DESIGN = "forgetsBusy"

(* What a waiting download takes from an answer without the file. A check is done on the site's own page, so the download
   says that from then on. One that no session can go with keeps waiting for its sign-in: nothing would lead it back there
   once the check is gone. The time of a busy site starts. *)
Learns ==
  /\ dl' = IF asks = "check" /\ dl = "waiting" /\ DESIGN # "keepsSaying" /\ (opens \/ DESIGN = "marksAll") THEN "check" ELSE dl
  /\ unsaid' = (unsaid \/ (asks = "check" /\ dl' = "waiting" /\ opens))
  /\ barred' = (barred \/ (dl = "waiting" /\ dl' = "check" /\ ~opens))
  /\ alone' = (alone \/ asks = "busy")
  /\ hurried' = (hurried \/ alone)

(* The question who asks, without a password: as the page opens, and at a tap before the unlock. Here it finds nobody a
   saved password could answer. *)
Look ==
  /\ dl = "waiting" /\ ui = "none" /\ asks \in {"check", "busy"} /\ MayAsk
  /\ Learns
  /\ UNCHANGED <<ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, toCheck, opens>>

(* The person taps a saved name of this address and area. Who asks is looked up again at that moment. *)
Tap ==
  /\ dl = "waiting" /\ ui = "none" /\ saved # "gone" /\ asks = "here" /\ taps < MaxTaps /\ MayAsk
  /\ ui' = "opening" /\ taps' = taps + 1
  /\ early' = IF DESIGN = "readsAtTap" THEN saved ELSE "none"
  /\ hurried' = (hurried \/ alone)
  /\ UNCHANGED <<dl, opened, held, disk, saved, site, asks, session, unlocked, wrong, away, stale, guessed, blamed, alone, toCheck, unsaid, opens, barred>>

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
  /\ UNCHANGED <<dl, held, disk, saved, site, asks, taps, wrong, away, guessed, blamed, met>>

(* The five minutes are running: no prompt. *)
StillOpen ==
  /\ ui = "opening" /\ session
  /\ Open
  /\ UNCHANGED <<dl, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, guessed, blamed, met>>

CloseUnlock ==
  /\ ui = "opening" /\ ~session
  /\ ui' = "none" /\ early' = "none"
  /\ UNCHANGED <<dl, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, met>>

SessionEnds ==
  /\ session /\ session' = FALSE
  /\ UNCHANGED <<dl, ui, early, opened, held, disk, saved, site, asks, unlocked, taps, wrong, away, stale, guessed, blamed, met>>

(* One request, which holds the password only when the site asks for it here, and never when the answer is a check. A site
   that asks nobody any more gives the file without a look at the password. The answer is given to the download only while
   that one still waits. *)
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
     THEN dl' = "running" /\ held' = opened /\ UNCHANGED <<alone, hurried, unsaid, barred>>
     ELSE Learns /\ held' = IF goesOn /\ DESIGN = "bindsLate" THEN opened ELSE held
  /\ toCheck' = (toCheck \/ (asks = "check" /\ DESIGN = "answersCheck"))
  /\ UNCHANGED <<early, disk, saved, site, asks, session, unlocked, taps, away, stale, opens>>

(* The next request of a running download, its first one too. When the site asks here, it gets the password this download
   holds, if any. A busy site is asked again later, and a check stops the download. One that ran with a password and that
   no session can go with then waits for its sign-in again. One without a password was never asked for one as far as
   Maglev knows, so it says that the site wants a check. *)
Fetch(elsewhere) ==
  /\ dl = "running"
  /\ IF asks \in {"nobody", "busy"}
     THEN UNCHANGED <<dl, held, wrong, away>>
     ELSE IF asks = "check"
     THEN /\ dl' = IF opens \/ held = "none" \/ DESIGN = "checkEndsRun" THEN "check" ELSE "waiting"
          /\ held' = "none" /\ UNCHANGED <<wrong, away>>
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
  /\ toCheck' = (toCheck \/ (asks = "check" /\ held # "none" /\ DESIGN = "answersCheck"))
  /\ barred' = (barred \/ (held # "none" /\ dl' = "check" /\ ~opens))
  /\ UNCHANGED <<ui, early, opened, saved, site, asks, session, unlocked, taps, stale, guessed, blamed, alone, hurried, unsaid, opens>>

(* You do the check on the site's page, and the download asks once more with what the site gave you (PassedCheck.tla). The
   site may want its sign-in after that. *)
PassCheck ==
  /\ dl = "check" /\ opens /\ asks \in {"here", "other", "nobody"} /\ MayAsk
  /\ dl' = IF asks = "nobody" THEN "running" ELSE "waiting"
  /\ hurried' = (hurried \/ alone)
  /\ UNCHANGED <<ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, alone, toCheck, unsaid, opens, barred>>

(* Where that page is no way on, you give the download its own link again, once the check is gone. It is asked at once and
   without a saved password, like any link you give: the time of a busy site is for the questions about a saved name. While
   the check or a busy site answers, nothing changes. *)
PasteAgain ==
  /\ dl = "check" /\ ~opens /\ asks \in {"here", "other", "nobody"}
  /\ dl' = IF asks = "nobody" THEN "running" ELSE IF DESIGN = "pasteForgets" THEN "check" ELSE "waiting"
  /\ barred' = (barred \/ dl' = "check")
  /\ UNCHANGED <<ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, alone, hurried, toCheck, unsaid, opens>>

TimePasses ==
  /\ alone /\ alone' = FALSE
  /\ UNCHANGED <<dl, ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, hurried, toCheck, unsaid, opens, barred>>

Pause ==
  /\ dl = "running" /\ dl' = "paused"
  /\ UNCHANGED <<ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, met>>

Resume ==
  /\ dl = "paused" /\ dl' = "running"
  /\ UNCHANGED <<ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, met>>

End(how) ==
  /\ \/ how = "done" /\ dl = "running" /\ (asks = "nobody" \/ (asks = "here" /\ held = site))
     \/ how = "removed" /\ dl \in {"waiting", "check", "running", "paused"}
  /\ dl' = how /\ held' = "none" /\ disk' = "none"
  /\ UNCHANGED <<ui, early, opened, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, met>>

SiteChanges ==
  /\ site = "old" /\ site' = "new"
  /\ UNCHANGED <<dl, ui, early, opened, held, disk, saved, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, met>>

(* The sign-in is switched off or on again, moves to another area, another server answers for this address, a check comes in
   front, or the site has too much to do. *)
AsksChanges(who) ==
  /\ asks # who /\ asks' = who
  /\ UNCHANGED <<dl, ui, early, opened, held, disk, saved, site, session, unlocked, taps, wrong, away, stale, guessed, blamed, met>>

EditSaved ==
  /\ saved = "old" /\ saved' = "new"
  /\ UNCHANGED <<dl, ui, early, opened, held, disk, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, met>>

DeleteSaved ==
  /\ saved # "gone" /\ saved' = "gone"
  /\ UNCHANGED <<dl, ui, early, opened, held, disk, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, met>>

(* Android closes Maglev: memory is gone, a busy site's time with it, and the saved record comes back. *)
Close ==
  /\ ui' = "none" /\ early' = "none" /\ opened' = "none" /\ held' = disk
  /\ session' = FALSE /\ unlocked' = FALSE /\ alone' = FALSE
  /\ UNCHANGED <<dl, disk, saved, site, asks, taps, wrong, away, stale, guessed, blamed, hurried, toCheck, unsaid, opens, barred>>

Next ==
  \/ Look \/ Tap \/ Unlock \/ StillOpen \/ CloseUnlock \/ SessionEnds \/ Answer
  \/ \E e \in BOOLEAN : Fetch(e)
  \/ PassCheck \/ PasteAgain \/ TimePasses
  \/ Pause \/ Resume \/ End("done") \/ End("removed")
  \/ SiteChanges \/ EditSaved \/ DeleteSaved \/ Close
  \/ \E w \in Askers : AsksChanges(w)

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
DroppedAtEnd == dl \in {"waiting", "check", "done", "removed"} => held = "none"
(* What goes out is what was saved when it was opened. *)
SavedNow == ~stale
(* Only a password the site has taken counts as one that works. The store then erases the one saved before it. *)
WorkedIsProven == ~guessed
(* "The site refused that password" is said only when the site got it and refused it. *)
RefusedWasSent == ~blamed
(* A check that a person is there gets no password, also when it asks for one. *)
NoneToCheck == ~toCheck
(* Once the site has answered a waiting download with a check, the download says so and offers the site's page, when that
   page is a way on for it. *)
CheckIsSaid == ~unsaid
(* Where it is none, a download that waits for its sign-in or runs with a password waits for it on, and one that met the
   check first waits for it once its own link meets the sign-in. So the saved name is offered once the check is gone. *)
NameComesBack == ~barred
(* A busy site is not asked again before its time is over. *)
BusyLeftAlone == ~hurried
=============================================================================
