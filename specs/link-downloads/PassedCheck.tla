---------------------------- MODULE PassedCheck ----------------------------
(* A download the site stopped to check for a person, or to ask for a sign-in, goes on once you have done that
   yourself in Maglev's browser.

   "Open page" (or "Sign in") opens the page the download came from. Maglev answers no check and signs in nowhere:
   when a page has loaded there it looks whether the cookies the link's own site gets have changed, and if they did, asks
   the same link once with the browser's session. AskBegins claims the one try that may be on its way, under the download
   list's lock. The network is asked outside the lock. AskEnds takes the answer in one more step, and only the site's own
   no is counted there: with no network, on a mobile network you ruled out, or with a busy server (AskLost) nothing was
   learned about the session, so it can be tried again at the next page load, but never before the time a busy server
   names, or a fixed one when it names none. When that time is over the page is looked at once more by itself.

   A session is a number that grows each time something the link's site gets changes: a passed check, a step of a
   sign-in, but also a cookie that means nothing. Maglev can't tell them apart, which is why the tries are limited.
   Cookies of other sites on the page (noise) are no reason to ask. A sign-in can take more steps than there are tries,
   so opening the page again yourself allows one more.

   A site can also take a session it already gave as signed in, with no new cookie for Maglev to see (Quiet), or keep the
   sign-in on another host than the link's. Then nothing starts by itself. For that, and for a sign-in that used up the
   tries, the strip over the page has "Try the download again": one tap (YouTapTryAgain) is one ask with the session the tab
   has now, whatever Maglev saw. It isn't one of the counted tries, and it waits for a busy server like any other. *)
EXTENDS Naturals

CONSTANTS
  DESIGN,   \* "lean" (PassedCheck.cfg), or a rejected one, named in the other .cfg files
  MaxJar,   \* the last session the browser gets to
  MaxOpens, \* how often you open the page
  Limit,    \* the site's noes before Maglev stops asking by itself
  Quiet     \* a sign-in can make a session good with no change that Maglev sees

VARIABLES
  st,      \* run, wait (needs_link, you can help), expired (needs_link, only a new link helps), ended (NOT_A_FILE), changed (FILE_CHANGED)
  bytes,   \* some of the file is saved
  link,    \* what the link leads to once the site is content: file, page (a real web page), other (another file by the time a session is tried)
  found,   \* the browser found it as a file on a page; FALSE: a link you pasted
  parts,   \* it runs over several connections
  kind,    \* the tab it was started from: normal, private
  lets,    \* the first session the site is content with; above MaxJar: never (a paywall, a judged connection)
  jar,     \* the normal tabs' session for the link's site now
  noise,   \* cookies of other sites changed since the last ask
  used,    \* the last session the site answered; 0: none (memory only)
  tries,   \* the site's noes since the last saved byte, without the extra ones (saved with the list)
  opens,   \* how often the page was opened
  extra,   \* opening the page again allows one more ask, not used yet (memory only)
  hand,    \* the page is open for this download: none, normal, private (the tab's kind)
  loaded,  \* what happened there: new (opened, nothing loaded yet), page (one finished loading, not looked at yet), title (it only
           \* changed its title), no (looked at)
  moved,   \* the session changed since Maglev last read it on that page
  late,    \* the one look after a busy server's time is owed to that page, or was had
  ask,     \* the session of the try on the network; 0: none
  stale,   \* that try asks a link you have replaced meanwhile
  busy,    \* the server was too busy, and the time to leave it alone is not over (memory only)
  tap,     \* Try the download again: no, want (tapped, its try has not begun), sent (its try is on the network), kept ("tapStays" only)
  stops,   \* how often the site stopped it
  n,       \* ghost: the site's noes since the last saved byte to tries that began by themselves, the extra ones too
  twice,   \* ghost: a session the site had answered was asked again though you had not opened the page again or tapped
  due,     \* ghost: a tap whose try hasn't begun (yes), none (no), or a tapped try began with no tap due (bad)
  owed,    \* ghost: a page loaded, its session changed or its first look met a busy server, and no look at it has begun since
  idle,    \* ghost: looks begun since anything last happened on the page
  mixed,   \* ghost: a normal session went with a private download, or a private page led to a try
  unasked, \* ghost: a try began with no page open, or with neither a look owed to the page nor your tap
  hurried, \* ghost: a try began before a busy server's time was over
  wrong,   \* ghost: a try was counted though the site never answered
  cut,     \* ghost: the answer to a session ended the download
  back,    \* ghost: a late answer put a link back that you had replaced
  lost     \* ghost: saved bytes were dropped, or another file was written after them

site == <<link, found, parts, kind>>
you == <<lets, jar, noise, opens, hand, loaded, moved, late>>
count == <<used, tries, extra>>
net == <<ask, stale, busy, tap>>
own == <<due, owed, idle>>
bad == <<twice, mixed, unasked, hurried, wrong, cut, back, lost>>
vars == <<st, bytes, site, you, count, net, stops, n, own, bad>>

TypeOK ==
  /\ st \in {"run", "wait", "expired", "ended", "changed"} /\ bytes \in BOOLEAN
  /\ link \in {"file", "page", "other"} /\ found \in BOOLEAN /\ parts \in BOOLEAN /\ kind \in {"normal", "private"}
  /\ lets \in 1..(MaxJar + 1) /\ jar \in 1..MaxJar /\ noise \in BOOLEAN /\ used \in 0..MaxJar
  /\ tries \in Nat /\ opens \in 0..MaxOpens /\ extra \in BOOLEAN
  /\ hand \in {"none", "normal", "private"} /\ loaded \in {"no", "new", "title", "page"}
  /\ moved \in BOOLEAN /\ late \in BOOLEAN /\ tap \in {"no", "want", "sent", "kept"}
  /\ due \in {"no", "yes", "bad"} /\ owed \in BOOLEAN /\ idle \in 0..3
  /\ ask \in 0..MaxJar /\ stale \in BOOLEAN /\ busy \in BOOLEAN /\ stops \in 0..2 /\ n \in Nat
  /\ twice \in BOOLEAN /\ mixed \in BOOLEAN /\ unasked \in BOOLEAN /\ hurried \in BOOLEAN /\ wrong \in BOOLEAN
  /\ cut \in BOOLEAN /\ back \in BOOLEAN /\ lost \in BOOLEAN

Init ==
  /\ st = "run" /\ bytes = FALSE
  /\ link \in {"file", "page", "other"} /\ found \in BOOLEAN /\ kind \in {"normal", "private"}
  \* Only "partsExpire" reads it, so for the others both values are the same model twice.
  /\ parts \in (IF DESIGN = "partsExpire" THEN BOOLEAN ELSE {TRUE})
  /\ lets \in 1..(MaxJar + 1) /\ jar = 1 /\ noise = FALSE /\ used = 1 /\ tries = 0 /\ opens = 0 /\ extra = FALSE
  /\ hand = "none" /\ loaded = "no" /\ ask = 0 /\ stale = FALSE /\ busy = FALSE /\ stops = 0 /\ n = 0
  /\ moved = FALSE /\ late = FALSE /\ tap = "no" /\ due = "no" /\ owed = FALSE /\ idle = 0
  /\ twice = FALSE /\ mixed = FALSE /\ unasked = FALSE /\ hurried = FALSE /\ wrong = FALSE /\ cut = FALSE /\ back = FALSE /\ lost = FALSE

\* ---- The site and the transfer ----

Content == used >= lets

Write ==
  /\ st = "run" /\ ~bytes /\ Content /\ link # "page"
  /\ bytes' = TRUE /\ tries' = 0 /\ n' = 0
  /\ UNCHANGED <<st, site, you, used, extra, net, stops, own, bad>>

\* The site is not content (any more).
Unhappy ==
  /\ st = "run" /\ stops < 2 /\ stops' = stops + 1
  /\ \/ ~Content /\ UNCHANGED lets
     \/ bytes /\ lets' \in (used + 1)..(MaxJar + 1)

\* A check, a sign-in or a refusal, which the site names itself. The download waits with its bytes, on one connection or
\* several ("pageEnds" is the first version: it ended).
SiteStops ==
  /\ Unhappy
  /\ IF DESIGN = "pageEnds" THEN st' = "ended" /\ lost' = bytes ELSE st' = "wait" /\ UNCHANGED lost
  /\ UNCHANGED <<bytes, site, jar, noise, opens, hand, loaded, moved, late, count, net, n, own, twice, mixed, unasked, hurried, wrong, cut, back>>

\* A web page in place of the file. It may be a sign-in, so a link the browser found as a file waits for you, on several
\* connections too ("partsExpire": there it only asked for a new link). For a link you pasted there is no page to look
\* at: with nothing saved it is a page and ends, and with bytes it keeps them and asks for a new link.
PageInstead ==
  /\ st = "run"
  /\ Unhappy \/ (~bytes /\ Content /\ link = "page" /\ UNCHANGED <<lets, stops>>)
  /\ st' = IF found /\ ~(DESIGN = "partsExpire" /\ parts) THEN "wait" ELSE IF bytes \/ found THEN "expired" ELSE "ended"
  /\ UNCHANGED <<bytes, site, jar, noise, opens, hand, loaded, moved, late, count, net, n, own, bad>>

\* ---- You, in the browser ----

\* Opening the page a second time is your own wish for another ask ("noReopen": it changed nothing).
YouOpenPage ==
  /\ st = "wait" /\ hand = "none" /\ opens < MaxOpens
  /\ hand' \in {"normal", "private"} /\ opens' = opens + 1 /\ loaded' = "new"
  /\ moved' = FALSE /\ late' = FALSE /\ owed' = FALSE /\ idle' = 0
  /\ extra' = (DESIGN # "noReopen" /\ (opens > 0 \/ tries > 0))
  /\ UNCHANGED <<st, bytes, site, lets, jar, noise, used, tries, net, stops, n, due, bad>>

\* A passed check, a step of a sign-in, or any other cookie the link's site gets.
SessionChanges ==
  /\ jar < MaxJar /\ jar' = jar + 1 /\ moved' = (hand # "none")
  /\ UNCHANGED <<st, bytes, site, lets, noise, opens, hand, loaded, late, count, net, stops, n, own, bad>>

\* The site takes the session it gave you before as signed in now. No cookie changes, or only one of another host.
SessionTurnsGood ==
  /\ Quiet /\ st = "wait" /\ hand # "none" /\ jar < lets /\ lets' = jar
  /\ UNCHANGED <<st, bytes, site, jar, noise, opens, hand, loaded, moved, late, count, net, stops, n, own, bad>>

\* The page's own site, or an advertiser on it, sets a cookie that never goes to the link's site.
OtherCookieChanges ==
  /\ hand # "none" /\ ~noise /\ noise' = TRUE
  /\ UNCHANGED <<st, bytes, site, lets, jar, opens, hand, loaded, moved, late, count, net, stops, n, own, bad>>

PageLoads ==
  /\ hand # "none" /\ (loaded # "page" \/ late) /\ loaded' = "page" /\ late' = FALSE
  /\ owed' = TRUE /\ idle' = 0
  /\ UNCHANGED <<st, bytes, site, lets, jar, noise, opens, hand, moved, count, net, stops, n, due, bad>>

\* The page already looked at stirs: its title, its #fragment. With a changed session (a login box that closed) that is one
\* more look, as after a load ("newPageOnly": it was none). With the same session it is none: a page can count down in its
\* title ("everyEvent" is the first version: each change was taken for a finished load).
PageStirs ==
  /\ hand # "none" /\ loaded = "no"
  /\ \/ moved /\ loaded' = (IF DESIGN = "newPageOnly" THEN loaded ELSE "page") /\ late' = FALSE /\ owed' = TRUE /\ idle' = 0
     \/ ~moved /\ DESIGN = "everyEvent" /\ loaded' = "title" /\ UNCHANGED <<late, owed, idle>>
  /\ UNCHANGED <<st, bytes, site, lets, jar, noise, opens, hand, moved, count, net, stops, n, due, bad>>

\* Leaving the browser or closing the tab. A try already on the network still brings its answer; a tap not sent yet is gone.
YouClosePage ==
  /\ hand # "none" /\ hand' = "none" /\ loaded' = "no" /\ moved' = FALSE /\ late' = FALSE
  /\ tap' = (IF tap = "want" THEN "no" ELSE tap) /\ due' = (IF due = "yes" THEN "no" ELSE due) /\ owed' = FALSE /\ idle' = 0
  /\ UNCHANGED <<st, bytes, site, lets, jar, noise, opens, count, ask, stale, busy, stops, n, bad>>

SessionFits == (hand = "normal" /\ kind = "normal") \/ (DESIGN = "anyJar" /\ hand # "none") \/ (DESIGN = "asksClosed" /\ kind = "normal")

\* Try the download again, on the strip while the download waits, also after the last no. Until the try of one tap has ended
\* another tap changes nothing. A tap while a try that began by itself is on the network waits for its answer.
YouTapTryAgain ==
  /\ st = "wait" /\ hand # "none" /\ SessionFits /\ tap = "no" /\ tap' = "want" /\ due' = "yes"
  /\ UNCHANGED <<st, bytes, site, you, count, ask, stale, busy, stops, n, owed, idle, bad>>

\* ---- Maglev ----

\* While tries are left, a changed session or a page opened again. After that both: the sign-in you came back to finish
\* must have moved on, or the one extra ask would be gone at the first page.
Changed == jar # used \/ (DESIGN = "wholeJar" /\ noise) \/ DESIGN = "everyLoad"
MayAskWith(x) == IF tries < Limit \/ DESIGN = "noLimit" THEN Changed \/ x ELSE x /\ Changed
MayAsk == MayAskWith(extra)
\* A tap is held to neither ("tapNeedsChange": it was taken for the page opened again).
MayTap == DESIGN # "tapNeedsChange" \/ MayAskWith(TRUE)

LeftAlone == busy /\ DESIGN # "noWait"
\* What lets a try begin after a look at the page, and after a tap ("tapSkipsWait": a tap asked a busy server at once).
LookStarts ==
  /\ st = "wait" /\ ask = 0 /\ SessionFits /\ MayAsk /\ ~LeftAlone
  /\ loaded \in {"page", "title"} \/ DESIGN \in {"asksClosed", "asksAgain"}
TapStarts == st = "wait" /\ ask = 0 /\ SessionFits /\ MayTap /\ (~LeftAlone \/ DESIGN = "tapSkipsWait")

\* "noWait": a busy server that named no time was asked again at once.
\* "countsFirst" is the first version: the try was counted and its session noted before the network was asked.
AskBegins(tapped) ==
  /\ IF tapped THEN TapStarts /\ tap \in {"want", "kept"} ELSE LookStarts
  /\ tap' = IF tapped THEN "sent" ELSE tap
  /\ IF tapped THEN UNCHANGED <<loaded, moved>> ELSE loaded' = "no" /\ moved' = FALSE
  /\ ask' = jar /\ stale' = FALSE /\ noise' = FALSE
  /\ IF DESIGN = "countsFirst" THEN used' = jar /\ tries' = tries + 1 ELSE UNCHANGED <<used, tries>>
  /\ twice' = (twice \/ (jar = used /\ ~extra /\ ~tapped))
  /\ IF tapped THEN due' = (IF due = "yes" THEN "no" ELSE "bad") /\ UNCHANGED <<owed, idle>>
               ELSE owed' = FALSE /\ idle' = (IF idle < 3 THEN idle + 1 ELSE 3) /\ UNCHANGED due
  /\ mixed' = (mixed \/ kind = "private" \/ hand = "private")
  /\ unasked' = (unasked \/ hand = "none" \/ (loaded # "page" /\ ~tapped))
  /\ hurried' = (hurried \/ busy)
  /\ UNCHANGED <<st, bytes, site, lets, jar, opens, hand, late, extra, busy, stops, n, wrong, cut, back, lost>>

\* Tapped too soon: nothing is asked, and the strip says how long the busy server is still left alone.
TapTooSoon ==
  /\ tap = "want" /\ ask = 0 /\ LeftAlone /\ ~TapStarts /\ tap' = "no" /\ due' = "no"
  /\ UNCHANGED <<st, bytes, site, you, count, ask, stale, busy, stops, n, owed, idle, bad>>

\* A page that loads while the server is left alone keeps its look until the time is over ("usesLook" is the first version:
\* the look was used up with nothing asked, so a sign-in finished meanwhile was never tried). So does a page that loads while a
\* try is on the network, also one from before you closed the page and opened it again ("losesLook": Rust refused that look,
\* and nothing took it again).
LookTooSoon ==
  /\ hand # "none" /\ loaded = "page" /\ loaded' = "no"
  /\ (DESIGN = "usesLook" /\ ask = 0 /\ busy) \/ (DESIGN = "losesLook" /\ ask # 0)
  /\ UNCHANGED <<st, bytes, site, lets, jar, noise, opens, hand, moved, late, count, net, stops, n, own, bad>>

\* The try of a tap has ended, so the button is free again ("tapStays": the tap was kept until the site gave the file).
TapEnds == tap' = IF tap # "sent" THEN tap ELSE IF DESIGN = "tapStays" /\ hand # "none" THEN "kept" ELSE "no"

\* The site was never asked, or said nothing about the session: no network, one you ruled out, a busy server, or a network
\* that sends every address to its own sign-in page (it waits the fixed time as well). After a busy answer to a look the page
\* is owed one more, once for each load ("looksOn": after every busy answer, so the server was asked for as long as the page
\* was open). A busy answer to a tap owes none: the strip says when to tap again.
AskLost ==
  /\ ask # 0 /\ ask' = 0 /\ stale' = FALSE
  /\ busy' \in (IF stale THEN {busy} ELSE BOOLEAN)
  /\ TapEnds
  /\ LET unseen == busy' /\ ~stale /\ tap # "sent" /\ hand # "none" /\ loaded = "no"
         more == unseen /\ IF late THEN DESIGN = "looksOn" ELSE DESIGN # "usesLook"
     IN /\ loaded' = IF more THEN "page" ELSE loaded
        /\ late' = (late \/ more)
  /\ owed' = (owed \/ (busy' /\ ~stale /\ tap # "sent" /\ hand # "none" /\ idle = 1))
  /\ wrong' = (wrong \/ DESIGN = "countsFirst")
  /\ UNCHANGED <<st, bytes, site, lets, jar, noise, opens, hand, moved, count, stops, n, due, idle>>
  /\ UNCHANGED <<twice, mixed, unasked, hurried, cut, back, lost>>

\* The time the busy server named is over, or the fixed one.
TimePasses ==
  /\ busy /\ busy' = FALSE
  /\ UNCHANGED <<st, bytes, site, you, count, ask, stale, tap, stops, n, own, bad>>

\* The site's no: still the check or the sign-in, a web page, or another file than the bytes saved. A no to your tap costs no
\* try, and leaves the one more you got for opening the page again. The download goes on
\* waiting ("lastEnds": a web page to the last try ended it, though you may still be on the way through the sign-in).
SaysNo ==
  /\ used' = ask /\ n' = IF tap = "sent" THEN n ELSE n + 1
  /\ extra' = (extra /\ tap = "sent")
  /\ tries' = IF extra \/ tap = "sent" \/ DESIGN = "countsFirst" THEN tries ELSE tries + 1
  /\ IF DESIGN = "lastEnds" /\ link = "page" /\ ~bytes /\ tries' >= Limit
       THEN st' = "ended" /\ hand' = "none" /\ cut' = TRUE
       ELSE UNCHANGED <<st, hand, cut>>
  /\ UNCHANGED <<bytes, back, lost>>

\* The file: the download goes on with that session.
SaysYes ==
  /\ st' = "run" /\ used' = ask /\ hand' = "none" /\ extra' = FALSE
  /\ back' = (back \/ stale)
  /\ lost' = (lost \/ (link = "other" /\ bytes))
  /\ UNCHANGED <<bytes, tries, n, cut>>

AskEnds ==
  /\ ask # 0 /\ ask' = 0 /\ stale' = FALSE
  /\ IF st # "wait" \/ (stale /\ DESIGN # "lateLink")
       THEN UNCHANGED <<st, bytes, used, tries, extra, hand, n, cut, back, lost>>
       ELSE IF ask >= lets /\ (link = "file" \/ (link = "other" /\ (~bytes \/ DESIGN = "takesAny"))) THEN SaysYes
       ELSE IF ask >= lets /\ link = "other" /\ DESIGN = "otherEnds"
              THEN st' = "changed" /\ hand' = "none" /\ cut' = TRUE /\ UNCHANGED <<bytes, used, tries, extra, n, back, lost>>
       ELSE SaysNo
  /\ IF st' = "run" THEN tap' = "no" /\ due' = "no" ELSE TapEnds /\ UNCHANGED due
  /\ IF hand' = "none" THEN owed' = FALSE /\ idle' = 0 ELSE UNCHANGED <<owed, idle>>
  /\ UNCHANGED <<site, lets, jar, noise, opens, loaded, moved, late, busy, stops>>
  /\ UNCHANGED <<twice, mixed, unasked, hurried, wrong>>

\* You paste another link that works: the count starts again. (What a pasted link may do is LinkRefresh.tla.)
YouPasteLink ==
  /\ st \in {"wait", "expired"} /\ link = "file"
  /\ st' = "run" /\ hand' = "none" /\ loaded' = "no" /\ busy' = FALSE /\ tries' = 0 /\ n' = 0 /\ extra' = FALSE /\ lets' = 1
  /\ stale' = (ask # 0) /\ tap' = IF tap = "sent" THEN tap ELSE "no"
  /\ moved' = FALSE /\ late' = FALSE /\ due' = "no" /\ owed' = FALSE /\ idle' = 0
  /\ UNCHANGED <<bytes, site, jar, noise, opens, used, ask, stops, bad>>

\* ---- Android ----

\* The session lived in memory only, so the download waits. The noes were saved with the step that counted them.
AndroidKillsMaglev ==
  /\ used # 0 /\ st \in {"run", "wait"}
  /\ st' = "wait" /\ used' = 0 /\ extra' = FALSE /\ hand' = "none" /\ loaded' = "no" /\ ask' = 0 /\ stale' = FALSE /\ busy' = FALSE
  /\ tap' = "no" /\ moved' = FALSE /\ late' = FALSE /\ due' = "no" /\ owed' = FALSE /\ idle' = 0
  /\ UNCHANGED <<bytes, site, lets, jar, noise, opens, tries, stops, n, bad>>

Next ==
  \/ Write \/ SiteStops \/ PageInstead
  \/ YouOpenPage \/ SessionChanges \/ SessionTurnsGood \/ OtherCookieChanges \/ PageLoads \/ PageStirs
  \/ YouClosePage \/ YouPasteLink \/ YouTapTryAgain
  \/ AskBegins(FALSE) \/ AskBegins(TRUE) \/ TapTooSoon \/ LookTooSoon \/ AskLost \/ TimePasses \/ AskEnds \/ AndroidKillsMaglev

Spec == Init /\ [][Next]_vars

\* ---- Rules ----

\* One try per change of what the link's own site gets, and one when you open the page again. Only your tap asks besides.
OneTryPerChange == ~twice
\* One tap is one try at most, whatever the answer.
OneTryPerTap == due # "bad"
\* A page that loaded gets its look, also when a busy server's time has to pass first, and so does a changed session when
\* the same page stirs, and a page that loads while a try from before is still on the network.
LookKept == owed /\ hand # "none" => loaded = "page"
\* After a busy answer the page gets one more look, not one after another.
OneLateLook == idle <= 2
\* Three noes at most, and one more for each time you opened the page again, until bytes arrive or you give another link. Your
\* taps are not in it: each is one try you asked for.
ThreeAtMost == n <= Limit + (IF opens > 0 THEN opens - 1 ELSE 0)
\* Only the site's own no is counted.
OnlyNoCounts == ~wrong
\* A busy server is left alone for the time it names, or a fixed one, also when you tap.
BusyLeftAlone == ~hurried
\* A normal session never goes with a private download, and a private page starts no try with the normal one.
SessionsApart == ~mixed
\* With the page closed nothing is tried, and every try follows a look owed to the page or your tap.
ClosedPageWaits == ~unasked
\* A page in place of a file the browser found always leaves you Open page, however many connections there were.
FoundPageWaits == ~(st = "expired" /\ found)
\* The answer to a session never ends a download: at worst it goes on waiting.
SessionNeverEnds == ~cut
\* You are done on the page: nothing is on its way, and the site would give the file to this session.
Done == st = "wait" /\ kind = "normal" /\ hand = "normal" /\ ask = 0 /\ ~busy /\ link = "file" /\ jar >= lets
\* The same, and the page is still owed a look.
Finished == Done /\ loaded = "page"
\* Would the download be asked if you opened the page once more now, and changed nothing there?
ReopenHelps == MayAskWith(DESIGN # "noReopen")
\* While tries are left, the download goes on by itself once you are done. Not so with Quiet (CheckQuietSignIn.cfg): that
\* stays, because there is nothing to see. Your tap gets it through (StripIsTrue).
GoesOn == Finished /\ tries < Limit => MayAsk
\* After the last no too, opening the page again gets it through when Maglev saw the change.
StillPossible == Finished => MayAsk \/ ReopenHelps
\* While tries are left, opening the page again helps with Quiet as well.
ReopenStillHelps == Finished /\ tries < Limit => MayAsk \/ ReopenHelps
\* The strip's button is true: once you are done you can tap, and the tapped try can begin at once. With Quiet, after the last
\* no and with no look owed, too. It asks the actions themselves, so a condition added to one of them shows here.
StripIsTrue == Done => (tap = "no" => ENABLED YouTapTryAgain) /\ (tap = "want" => ENABLED AskBegins(TRUE))
\* A late answer never brings back a link you replaced.
YourLinkStays == ~back
\* Saved bytes stay, and another file is never written after them.
BytesKept == ~lost
=============================================================================
