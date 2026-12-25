---------------------------- MODULE PassedCheck ----------------------------
(* A download the site stopped to check for a person, or to ask for a sign-in, goes on once you have done that
   yourself in Maglev's browser.

   "Open page" (or "Sign in") opens the page the download came from. Maglev answers no check and signs in nowhere:
   it only looks whether the browser's session for the site changed, and if it did, asks the same link once with it.
   The try is claimed and counted under the download list's lock, in the step that notes which session it goes with
   (AskBegins); the network is asked outside the lock, and the answer is taken in one more step, only while the
   download still waits (AskEnds). So a session is tried once, three changed ones at most, and then the download
   says the site still says no.

   A session is a number that grows each time something in it changes: a passed check, a sign-in, but also a cookie
   that means nothing. Maglev can't tell them apart, which is why the tries are limited. *)
EXTENDS Naturals

CONSTANTS
  DESIGN,  \* "lean" (PassedCheck.cfg), or a rejected one: "everyLoad", "noLimit", "pageEnds", "pageWaits", "anyJar", "asksClosed", "takesAny"
  MaxJar,  \* the last session the browser gets to
  Limit    \* tries before Maglev stops asking

VARIABLES
  st,      \* run, wait (needs_link), ended (NOT_A_FILE), changed (FILE_CHANGED)
  bytes,   \* some of the file is saved
  link,    \* what the link leads to once the site is content: file, page (a real web page), other (another file by the time a session is tried)
  found,   \* the browser found it as a file on a page; FALSE: a link you pasted
  kind,    \* the tab it was started from: normal, private
  lets,    \* the first session the site is content with; above MaxJar: never (a paywall, a judged connection)
  jar,     \* the normal tabs' session now
  used,    \* the session the download was last asked with; 0: none (memory only)
  tries,   \* sessions tried since the last saved byte (saved with the list)
  hand,    \* the page is open for this download: none, normal, private (the tab's kind)
  ask,     \* a try is on the network
  stops,   \* how often the site stopped it
  n,       \* ghost: tries really made since the last saved byte
  twice,   \* ghost: one session was tried twice
  mixed,   \* ghost: a normal session went with a private download, or a private page led to a try
  unasked, \* ghost: a try began with no page open
  sawPage, \* ghost: a try with nothing saved got the real web page
  lost     \* ghost: saved bytes were dropped, or another file was written after them

vars == <<st, bytes, link, found, kind, lets, jar, used, tries, hand, ask, stops, n, twice, mixed, unasked, sawPage, lost>>
fixed == <<link, found, kind>>
ghosts == <<n, twice, mixed, unasked, sawPage, lost>>

TypeOK ==
  /\ st \in {"run", "wait", "ended", "changed"} /\ bytes \in BOOLEAN
  /\ link \in {"file", "page", "other"} /\ found \in BOOLEAN /\ kind \in {"normal", "private"}
  /\ lets \in 1..(MaxJar + 1) /\ jar \in 1..MaxJar /\ used \in 0..MaxJar
  /\ tries \in Nat /\ hand \in {"none", "normal", "private"} /\ ask \in BOOLEAN /\ stops \in 0..2
  /\ n \in Nat /\ twice \in BOOLEAN /\ mixed \in BOOLEAN /\ unasked \in BOOLEAN /\ sawPage \in BOOLEAN /\ lost \in BOOLEAN

Init ==
  /\ st = "run" /\ bytes = FALSE
  /\ link \in {"file", "page", "other"} /\ found \in BOOLEAN /\ kind \in {"normal", "private"}
  /\ lets \in 1..(MaxJar + 1) /\ jar = 1 /\ used = 1 /\ tries = 0
  /\ hand = "none" /\ ask = FALSE /\ stops = 0
  /\ n = 0 /\ twice = FALSE /\ mixed = FALSE /\ unasked = FALSE /\ sawPage = FALSE /\ lost = FALSE

\* ---- The site and the transfer ----

Content == used >= lets

Write ==
  /\ st = "run" /\ ~bytes /\ Content /\ link # "page"
  /\ bytes' = TRUE /\ tries' = 0 /\ n' = 0
  /\ UNCHANGED <<st, fixed, lets, jar, used, hand, ask, stops, twice, mixed, unasked, sawPage, lost>>

\* The site stops a download with a check, a sign-in or a page in place of the file. With bytes saved it always waits
\* and keeps them ("pageEnds" is the first version: a page ends it).
SiteStops ==
  /\ st = "run" /\ stops < 2 /\ stops' = stops + 1
  /\ \/ ~Content /\ UNCHANGED lets
     \/ bytes /\ lets' \in (used + 1)..(MaxJar + 1)
  /\ IF DESIGN = "pageEnds" THEN st' = "ended" /\ lost' = bytes ELSE st' = "wait" /\ UNCHANGED lost
  /\ UNCHANGED <<bytes, fixed, jar, used, tries, hand, ask, n, twice, mixed, unasked, sawPage>>

\* A real web page and nothing saved: a pasted link ends at once. One the browser found as a file waits for you.
PageAnswers ==
  /\ st = "run" /\ ~bytes /\ Content /\ link = "page"
  /\ st' = IF found THEN "wait" ELSE "ended"
  /\ UNCHANGED <<bytes, fixed, lets, jar, used, tries, hand, ask, stops, ghosts>>

\* ---- You, in the browser ----

MayAsk == st = "wait" /\ (tries < Limit \/ DESIGN = "noLimit")

YouOpenPage ==
  /\ MayAsk /\ hand = "none" /\ hand' \in {"normal", "private"}
  /\ UNCHANGED <<st, bytes, fixed, lets, jar, used, tries, ask, stops, ghosts>>

\* A passed check, a sign-in, or any other cookie. In a private tab only that tab's own session changes.
SessionChanges ==
  /\ jar < MaxJar /\ jar' = jar + 1
  /\ UNCHANGED <<st, bytes, fixed, lets, used, tries, hand, ask, stops, ghosts>>

\* Leaving the browser or closing the tab. A try already on the network still brings its answer.
YouClosePage ==
  /\ hand # "none" /\ hand' = "none"
  /\ UNCHANGED <<st, bytes, fixed, lets, jar, used, tries, ask, stops, ghosts>>

\* ---- Maglev ----

SessionFits == (hand = "normal" /\ kind = "normal") \/ (DESIGN = "anyJar" /\ hand # "none") \/ (DESIGN = "asksClosed" /\ kind = "normal")

AskBegins ==
  /\ MayAsk /\ ~ask /\ SessionFits
  /\ jar # used \/ DESIGN = "everyLoad"
  /\ ask' = TRUE /\ used' = jar /\ tries' = tries + 1 /\ n' = n + 1
  /\ twice' = (twice \/ jar = used)
  /\ mixed' = (mixed \/ kind = "private" \/ hand = "private")
  /\ unasked' = (unasked \/ hand = "none")
  /\ UNCHANGED <<st, bytes, fixed, lets, jar, hand, stops, sawPage, lost>>

AskEnds ==
  /\ ask /\ ask' = FALSE
  /\ IF st # "wait" \/ ~Content
       THEN UNCHANGED <<st, hand, sawPage, lost>>
       ELSE CASE link = "page" /\ ~bytes ->
                   \* Before the last try it may be the sign-in page you are still on.
                   /\ sawPage' = (tries >= Limit) /\ UNCHANGED lost
                   /\ IF DESIGN = "pageWaits" \/ tries < Limit THEN UNCHANGED <<st, hand>> ELSE st' = "ended" /\ hand' = "none"
              [] link = "page" /\ bytes -> UNCHANGED <<st, hand, sawPage, lost>>
              \* The size and the ETag say it is another file than the bytes saved.
              [] link = "other" /\ bytes /\ DESIGN # "takesAny" -> st' = "changed" /\ hand' = "none" /\ UNCHANGED <<sawPage, lost>>
              [] OTHER -> /\ st' = "run" /\ hand' = "none" /\ UNCHANGED sawPage
                          /\ lost' = (lost \/ (link = "other" /\ bytes))
  /\ UNCHANGED <<bytes, fixed, lets, jar, used, tries, stops, n, twice, mixed, unasked>>

\* You paste another link that works: the count starts again. (What a pasted link may do is LinkRefresh.tla.)
YouPasteLink ==
  /\ st = "wait" /\ link = "file"
  /\ st' = "run" /\ hand' = "none" /\ tries' = 0 /\ n' = 0 /\ lets' = 1
  /\ UNCHANGED <<bytes, fixed, jar, used, ask, stops, twice, mixed, unasked, sawPage, lost>>

\* ---- Android ----

\* The session lived in memory only, so the download waits; the count was saved in the step that made the try.
AndroidKillsMaglev ==
  /\ used # 0 /\ st \in {"run", "wait"}
  /\ st' = "wait" /\ used' = 0 /\ hand' = "none" /\ ask' = FALSE
  /\ UNCHANGED <<bytes, fixed, lets, jar, tries, stops, ghosts>>

Next ==
  \/ Write \/ SiteStops \/ PageAnswers
  \/ YouOpenPage \/ SessionChanges \/ YouClosePage \/ YouPasteLink
  \/ AskBegins \/ AskEnds \/ AndroidKillsMaglev

Spec == Init /\ [][Next]_vars

\* ---- Rules ----

\* One try per change of the session.
OneTryPerChange == ~twice
\* Three at most, until bytes arrive or you give another link.
ThreeAtMost == n <= Limit
\* A normal session never goes with a private download, and a private page starts no try with the normal one.
SessionsApart == ~mixed
\* With the page closed nothing is tried: the download waits.
ClosedPageWaits == ~unasked
\* A link that is a web page, with nothing saved, ends when the last try got the page.
RealPageEnds == ~(sawPage /\ st = "wait")
\* Saved bytes stay, and another file is never written after them.
BytesKept == ~lost
=============================================================================
