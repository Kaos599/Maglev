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
   paused or removed, its link can run out, and Android can close Maglev. The person
   can also give the download a link again: its own, another one, or its own without
   the secret (PasteAgain, PasteOther, PasteCut). A site can also refuse a link with a 401 that asks for no name and
   password: that is only its no to the link.

   A server may send the download on to another address (Fetch with elsewhere).
   Several connections of one download ask the site at the same time. *)

EXTENDS Naturals

CONSTANTS
  DESIGN  \* "askEachTime" (SignIn.cfg), or a rejected one: "triesAgain", "allAtOnce",
          \* "readsAtTap", "followsMoves", "keptInRecord", "answersItself", "bindsLate",
          \* "yesIsProof", "blamesPassword", "answersCheck", "keepsSaying", "marksAll", "forgetsBusy",
          \* "checkEndsRun", "pasteForgets", "restartForgets", "lossForgets", "cutForgets", "asksCut", "takesOther",
          \* "takesCut", "keepsOld", "takesRefused", "bytesForget", "sizeIsProof", "wholeIsProof",
          \* "endsAtBytes", "trustsFresh"

VARIABLES
  dl,       \* the download: "waiting" (for a sign-in: the site asked with a 401), "check" (for you, on the site's page; also after a
            \* plain refusal, which may be a check that Maglev doesn't know, and after a web page in place of the file),
            \* "unsure" (it says that it wants a sign-in, but no 401 says so: a restart lost what its link needs, or a link with
            \* a user name of its own was refused), "running", "paused", "done", "removed",
            \* "changed" (it ended because the link leads to another file; its bytes are untouched. Only rejected designs do this)
  ui,       \* the tap: "none", "opening" (the saved password is being opened, maybe behind the prompt), "sending"
  early,    \* what was read from the store at the tap ("readsAtTap" only)
  opened,   \* the password that was opened, until the site has answered
  held,     \* the password this download shows when its site asks: "none", "old", "new"
  disk,     \* the same, in the saved record
  saved,    \* the saved password: "old", "new" (edited), "gone" (deleted)
  site,     \* the password the site takes
  asks,     \* who asks for this file: "here" (the address and area it is saved for), "other", "nobody", "check" (a check
            \* that a person is there, also one that names the area of the sign-in), "busy" (the site answers nobody), "token" (a
            \* 401 without a prompt: how a site says that the token in a link is wrong or ran out)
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
  way,      \* can the browser's session go with this download, so that the site's page is a way on? "page": yes. "tab": no, it
            \* is from a private tab. "name": no, its link has a user name of its own. A saved password takes the place of that
            \* name, so from then on the page is a way on
  loses,    \* what the saved record leaves out, so that a restart loses it: "nothing", "session" (a cookie or the link's own user
            \* name; the link itself is whole), "link" (the secret in the link's query)
  cut,      \* the link this download has now lost its secret to a restart
  barred,   \* a download lost its sign-in to a check or a restart, though it waited for it or ran with a password, or didn't take
            \* it back when its own link, given again, met the sign-in
  known,    \* what tells the file that a link leads to from the download's own: "tag" (its ETag or date), "bytes" (none of these,
            \* but the size of the whole file and at least 64 KB on disk that the server can go on from), "no"
  link,     \* the link this download has: "own", "old" (its own, but the token in it ran out), "other" (one you gave that leads
            \* to another file)
  moved,    \* the download took another link while a password was on its way to the site
  behind,   \* you gave a download that waits for its sign-in its own link with a fresh token, and it kept the one it had
  fooled    \* a link that the site refused without a prompt was taken, as if it had worked

given == <<known, link, moved, behind, fooled>>
met == <<alone, hurried, toCheck, unsaid, way, loses, cut, barred, given>>
vars == <<dl, ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, met>>

Passwords == {"none", "old", "new"}
MaxTaps == 3
Askers == {"here", "other", "nobody", "check", "busy", "token"}
(* A cut link gets no session either: it is no longer the link the site knows. *)
Opens == way = "page" /\ ~cut

TypeOK ==
  /\ dl \in {"waiting", "check", "unsure", "running", "paused", "done", "removed", "changed"}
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
  /\ way \in {"page", "tab", "name"} /\ loses \in {"nothing", "session", "link"}
  /\ cut \in BOOLEAN /\ barred \in BOOLEAN
  /\ known \in {"no", "bytes", "tag"} /\ link \in {"own", "old", "other"} /\ moved \in BOOLEAN /\ behind \in BOOLEAN
  /\ fooled \in BOOLEAN

(* An unlock for filling in a page may have started the five minutes already. *)
Init ==
  /\ dl = "running" /\ ui = "none"
  /\ early = "none" /\ opened = "none" /\ held = "none" /\ disk = "none"
  /\ saved = "old" /\ site \in {"old", "new"} /\ asks = "here"
  /\ session \in BOOLEAN /\ unlocked = session
  /\ taps = 0 /\ wrong = 0
  /\ away = FALSE /\ stale = FALSE /\ guessed = FALSE /\ blamed = FALSE
  /\ alone = FALSE /\ hurried = FALSE /\ toCheck = FALSE /\ unsaid = FALSE
  /\ way \in {"page", "tab", "name"} /\ loses \in {"nothing", "session", "link"}
  /\ (way = "name" => loses # "nothing")
  /\ cut = FALSE /\ barred = FALSE
  /\ known \in {"no", "bytes", "tag"} /\ (known # "no" => loses = "link") \* it matters for no other link
  /\ link = "own" /\ moved = FALSE /\ behind = FALSE /\ fooled = FALSE

(* A busy site is asked nothing before its time is over, also when the person taps. *)
MayAsk == ~alone \/ DESIGN = "forgetsBusy"

(* What a waiting download takes from an answer without the file. A check is done on the site's own page, so the download
   says that from then on. One that no session can go with keeps waiting for its sign-in: nothing would lead it back there
   once the check is gone. The time of a busy site starts. *)
Learns ==
  /\ dl' = IF asks = "check" /\ dl = "waiting" /\ DESIGN # "keepsSaying" /\ (Opens \/ DESIGN = "marksAll") THEN "check" ELSE dl
  /\ unsaid' = (unsaid \/ (asks = "check" /\ dl' = "waiting" /\ Opens))
  /\ barred' = (barred \/ (dl = "waiting" /\ dl' = "check" /\ ~Opens))
  /\ alone' = (alone \/ asks = "busy")
  /\ hurried' = (hurried \/ alone)

(* The question who asks, without a password: as the page opens, and at a tap before the unlock. Here it finds nobody a
   saved password could answer. *)
Look ==
  /\ dl = "waiting" /\ ui = "none" /\ asks \in {"check", "busy"} /\ MayAsk
  /\ Learns
  /\ UNCHANGED <<ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, toCheck, way, loses, cut, given>>

(* The person taps a saved name of this address and area. Who asks is looked up again at that moment. *)
Tap ==
  /\ dl = "waiting" /\ ui = "none" /\ saved # "gone" /\ asks = "here" /\ taps < MaxTaps /\ MayAsk
  /\ ui' = "opening" /\ taps' = taps + 1
  /\ early' = IF DESIGN = "readsAtTap" THEN saved ELSE "none"
  /\ hurried' = (hurried \/ alone)
  /\ UNCHANGED <<dl, opened, held, disk, saved, site, asks, session, unlocked, wrong, away, stale, guessed, blamed, alone, toCheck, unsaid, way, loses, cut, barred, given>>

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
   that asks nobody any more gives the file without a look at the password. A link that ran out gets no file. The answer is
   given to the download only while that one still waits with the link that was asked, and only when the file is its own as
   far as Maglev can tell. A link to another file changes nothing then: the download waits on with its bytes, and you can
   give it the right one. That goes for every link you gave, also for one that differs only in what looks like a fresh token.
   Without an ETag or a date the size is compared first, and then the bytes on disk, before the link is taken. That needs a
   server that sends ranges. One that sends the file whole shows nothing, and the download would then start over with it, so
   its link is not taken either, also when it is the download's own. The page then says to add the download again, and calls
   the file another one only when bytes or sizes were compared and differ. (A link that you never replaced needs no such look. The
   model lets that one wait too when no ranges come, which breaks no rule, and it goes on when they do.) *)
Answer(sameSize, ranges) ==
  LET shows == asks = "nobody" \/ (asks = "here" /\ opened = site)
      fits == /\ ~moved
              /\ \/ link = "own" /\ (known # "bytes" \/ ranges)
                 \/ link = "other" /\ known = "no"
                 \/ link = "other" /\ known = "bytes" /\ sameSize /\ (DESIGN = "sizeIsProof" \/ (DESIGN = "wholeIsProof" /\ ~ranges))
      ends == /\ ~moved /\ shows /\ link = "other" /\ ~fits
              /\ \/ known = "bytes" /\ sameSize /\ DESIGN = "endsAtBytes"
                 \/ known = "tag" /\ DESIGN = "trustsFresh"
      took == asks = "here" /\ opened = site /\ fits
      refused == asks = "here" /\ opened # site
      goesOn == took \/ (asks = "nobody" /\ fits)
      counts == IF DESIGN = "yesIsProof" THEN goesOn ELSE took
      blames == IF DESIGN = "blamesPassword" THEN ~goesOn ELSE refused
  IN
  /\ ui = "sending"
  /\ ui' = "none" /\ opened' = "none"
  /\ wrong' = IF refused THEN wrong + 1 ELSE wrong
  /\ guessed' = (guessed \/ (counts /\ ~took))
  /\ blamed' = (blamed \/ (blames /\ ~refused))
  /\ IF goesOn /\ dl = "waiting"
     THEN /\ dl' = "running" /\ held' = opened /\ way' = (IF way = "name" THEN "page" ELSE way)
          /\ UNCHANGED <<alone, hurried, unsaid, barred>>
     ELSE IF moved
     THEN UNCHANGED <<dl, held, way, alone, hurried, unsaid, barred>>
     ELSE IF ends /\ dl = "waiting"
     THEN dl' = "changed" /\ UNCHANGED <<held, way, alone, hurried, unsaid, barred>>
     ELSE Learns /\ way' = way /\ held' = IF goesOn /\ DESIGN = "bindsLate" THEN opened ELSE held
  /\ toCheck' = (toCheck \/ (asks = "check" /\ DESIGN = "answersCheck"))
  /\ moved' = FALSE
  /\ UNCHANGED <<early, disk, saved, site, asks, session, unlocked, taps, away, stale, loses, cut, known, link, behind, fooled>>

(* The next request of a running download, its first one too. When the site asks here, it gets the password this download
   holds, if any. A busy site is asked again later, and a check stops the download. One that ran with a password and that
   no session can go with then waits for its sign-in again. One without a password was never asked for one as far as
   Maglev knows, so it says that the site wants a check. When nothing marks the refusal as a check, a link with a user name
   of its own says that it wants a sign-in, because that name may be the reason. *)
Fetch(elsewhere) ==
  /\ dl = "running"
  /\ IF asks \in {"nobody", "busy"}
     THEN UNCHANGED <<dl, held, wrong, away>>
     ELSE IF asks = "check"
     THEN /\ dl' \in IF held = "none" THEN (IF way = "name" THEN {"check", "unsure"} ELSE {"check"})
                    ELSE IF Opens \/ DESIGN = "checkEndsRun" THEN {"check"} ELSE {"waiting"}
          /\ held' = "none" /\ UNCHANGED <<wrong, away>>
     ELSE IF held = "none"
     THEN /\ IF DESIGN = "answersItself" /\ saved # "gone" /\ asks = "here"
             THEN dl' = "running" /\ held' = saved
             ELSE dl' = "waiting" /\ held' = "none"
          /\ UNCHANGED <<wrong, away>>
     ELSE IF asks \in {"other", "token"}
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
  /\ barred' = (barred \/ (held # "none" /\ dl' = "check" /\ ~Opens))
  /\ UNCHANGED <<ui, early, opened, saved, site, asks, session, unlocked, taps, stale, guessed, blamed, alone, hurried, unsaid, way, loses, cut, given>>

(* You do the check on the site's page, and the download asks once more with what the site gave you (PassedCheck.tla). The
   site may want its sign-in after that. A link that ran out, or that leads to another file, leaves it waiting. *)
PassCheck ==
  /\ dl \in {"check", "unsure"} /\ Opens /\ asks \in {"here", "other", "token", "nobody"} /\ MayAsk
  /\ dl' = IF asks # "nobody" THEN "waiting" ELSE IF link = "own" THEN "running" ELSE dl
  /\ hurried' = (hurried \/ alone)
  /\ UNCHANGED <<ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, alone, toCheck, unsaid, way, loses, cut, barred, given>>

(* The token in the link runs out while the download waits. What a running download does then is LinkRefresh.tla. *)
LinkRunsOut ==
  /\ dl = "waiting" /\ loses = "link" /\ link = "own"
  /\ link' = "old"
  /\ UNCHANGED <<dl, ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, alone, hurried, toCheck, unsaid, way, loses, cut, barred, known, moved, behind, fooled>>

(* Where that page is no way on, or no 401 says yet that the site wants a sign-in, you give the download its own link again,
   once the check is gone. You also do while it waits for the sign-in, when the token in its link ran out. It is asked at
   once and without a saved password, like any link you give: the time of a busy site is for the questions about a saved
   name. While the check or a busy site answers, nothing changes.
   A 401 shows no file. As long as the download has its whole link, that link says whether the one you gave is the same: only
   its token, its signature or the time it runs out may be another. Once the link is cut, nothing in the list says what the
   secret was, so the link you gave is taken only when the download knows its file, because the sign-in, or the bytes on disk,
   can then still tell. For any other one the way on is to remove it and add the link again.
   A 401 without a prompt is no sign-in that a name and password could answer. The site refused that link: nothing changes.
   The link you gave takes the place of the one the download had, in the same step: the questions that follow, and the
   password, go to the link the download has. *)
PasteAgain ==
  LET forgets == /\ dl # "waiting"
                 /\ \/ DESIGN = "pasteForgets"
                    \/ DESIGN = "lossForgets" /\ dl = "unsure"
                    \/ DESIGN = "cutForgets" /\ cut
      tells == known = "tag" \/ (known = "bytes" /\ DESIGN # "bytesForget")
      takes == \/ asks = "nobody"
               \/ asks = "token" /\ DESIGN = "takesRefused"
               \/ asks \in {"here", "other"} /\ ~forgets /\ (~cut \/ tells)
  IN
  /\ dl \in {"unsure", "waiting"} \/ (dl = "check" /\ ~Opens)
  /\ asks \in {"here", "other", "token", "nobody"}
  /\ dl' = IF asks = "nobody" THEN "running" ELSE IF takes THEN "waiting" ELSE dl
  /\ cut' = (cut /\ (~takes \/ (DESIGN = "asksCut" /\ dl' = "waiting")))
  /\ link' = IF takes /\ ~(DESIGN = "keepsOld" /\ dl' = dl) THEN "own" ELSE link
  /\ moved' = (moved \/ (ui = "sending" /\ link' # link))
  /\ behind' = (behind \/ (asks # "token" /\ dl = "waiting" /\ link' # "own"))
  /\ barred' = (barred \/ (asks # "token" /\ dl # "waiting" /\ dl' = dl /\ (~cut \/ known # "no")))
  /\ fooled' = (fooled \/ (asks = "token" /\ takes))
  /\ UNCHANGED <<ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, alone, hurried, toCheck, unsaid, way, loses, known>>

(* The same with a link to another file where the link alone doesn't say so: the download's own is cut, or they differ only in
   a `key` or a time, which can be a secret on one site and name the file on another. Its 401 doesn't say so either. Only a
   download that knows its file takes it, because the sign-in then finds out. Any other one keeps what it has, and a link that
   is plainly another one, as with another `id`, changes nothing. A link that brings a file at once is LinkRefresh.tla.
   Not in the model: a site whose `token` itself names the file. Such a link looks like the download's own with a fresh token,
   and with nothing known about the file it is taken for that. *)
PasteOther ==
  LET takes == \/ DESIGN = "takesOther" /\ asks # "token"
               \/ known # "no" /\ (dl # "check" \/ ~Opens) /\ (asks # "token" \/ DESIGN = "takesRefused")
  IN
  /\ dl \in {"check", "unsure", "waiting"} /\ asks \in {"here", "other", "token"}
  /\ dl' = IF takes THEN "waiting" ELSE dl
  /\ cut' = (cut /\ ~takes)
  /\ link' = IF takes THEN "other" ELSE link
  /\ fooled' = (fooled \/ (asks = "token" /\ takes))
  /\ moved' = (moved \/ (ui = "sending" /\ link' # link))
  /\ UNCHANGED <<ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, alone, hurried, toCheck, unsaid, way, loses, barred, known, behind>>

(* The same with the cut link itself, as a page without the secret shows it. It is not the link the site knows, also in a list
   that can't say whether its link was cut. *)
PasteCut ==
  /\ dl \in {"check", "unsure"} /\ cut /\ asks \in {"here", "other"}
  /\ dl' = IF DESIGN = "takesCut" THEN "waiting" ELSE dl
  /\ UNCHANGED <<ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, met>>

TimePasses ==
  /\ alone /\ alone' = FALSE
  /\ UNCHANGED <<dl, ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, hurried, toCheck, unsaid, way, loses, cut, barred, given>>

Pause ==
  /\ dl = "running" /\ dl' = "paused"
  /\ UNCHANGED <<ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, met>>

Resume ==
  /\ dl = "paused" /\ dl' = "running"
  /\ UNCHANGED <<ui, early, opened, held, disk, saved, site, asks, session, unlocked, taps, wrong, away, stale, guessed, blamed, met>>

End(how) ==
  /\ \/ how = "done" /\ dl = "running" /\ (asks = "nobody" \/ (asks = "here" /\ held = site))
     \/ how = "removed" /\ dl \in {"waiting", "check", "unsure", "running", "paused", "changed"}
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

(* Android closes Maglev: memory is gone, a busy site's time with it, and the saved record comes back. What the record left out
   is gone too. A download that ran or was paused then can't go on with its link, and says that it wants a sign-in without
   having heard so from the site. One that waits for its sign-in heard it, and with its link whole it can still be asked who
   wants it, so it waits on. One that waits for a check stays so, and a plain refusal does not. *)
Close ==
  /\ dl' \in CASE dl \in {"running", "paused"} /\ loses # "nothing" -> {"unsure"}
               [] dl = "waiting" /\ (loses = "link" \/ (loses = "session" /\ DESIGN = "restartForgets")) -> {"unsure"}
               [] dl = "check" /\ loses # "nothing" -> {"check", "unsure"}
               [] OTHER -> {dl}
  /\ cut' = (loses = "link" /\ dl \in {"waiting", "check", "unsure", "running", "paused"})
  /\ barred' = (barred \/ (dl = "waiting" /\ dl' = "unsure" /\ loses = "session"))
  /\ ui' = "none" /\ early' = "none" /\ opened' = "none" /\ held' = disk
  /\ session' = FALSE /\ unlocked' = FALSE /\ alone' = FALSE /\ moved' = FALSE
  /\ UNCHANGED <<disk, saved, site, asks, taps, wrong, away, stale, guessed, blamed, hurried, toCheck, unsaid, way, loses, known, link, behind, fooled>>

Next ==
  \/ Look \/ Tap \/ Unlock \/ StillOpen \/ CloseUnlock \/ SessionEnds
  \/ \E s, r \in BOOLEAN : Answer(s, r)
  \/ \E e \in BOOLEAN : Fetch(e)
  \/ PassCheck \/ LinkRunsOut \/ PasteAgain \/ PasteOther \/ PasteCut \/ TimePasses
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
DroppedAtEnd == dl \in {"waiting", "check", "unsure", "done", "removed", "changed"} => held = "none"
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
(* Where it is none, a download that waits for its sign-in or runs with a password waits for it on. A restart takes the
   sign-in from none that still has its whole link. One that met the check first, or only lost what its link needs, waits for
   it once its own link meets the sign-in, unless that link is cut and the download knows nothing about its file. So the
   saved name is offered once the check is gone. *)
NameComesBack == ~barred
(* A download that runs, or that the site is asked about, has its whole link: no question and no password goes to a cut one. *)
WholeLink == dl \in {"waiting", "running", "paused"} => ~cut
(* No link to another file ever gets that file in place of the download's own. *)
OwnLink == dl \in {"running", "paused", "done"} => link # "other"
(* A download that waits for its sign-in takes its own link with a fresh token. It never keeps one that ran out. *)
FreshLink == ~behind
(* A link that the site refuses without asking for a name and password is never taken as one that worked. *)
RefusedIsNoSuccess == ~fooled
(* A download waits on after a link to another file, whatever told the two files apart, so the right link still fits. *)
WaitsOn == dl # "changed"
(* A busy site is not asked again before its time is over. *)
BusyLeftAlone == ~hurried
=============================================================================
