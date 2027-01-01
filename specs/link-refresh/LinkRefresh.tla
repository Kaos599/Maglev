---------------------------- MODULE LinkRefresh ----------------------------
(* One video-site download whose link was refused. Its page is read again for a *)
(* fresh link by the service while no screen is open, or by the screen.         *)
EXTENDS Naturals

CONSTANT DESIGN \* "shipped", "recordLate", "noClaim" or "noRecheck"

VARIABLES
  link,    \* "refused" while the download waits for a link, "good" once it took one
  made,    \* tries really made since the last new byte; no design can read it
  book,    \* tries the next start counts (on disk, except for a private download)
  waited,  \* the wait after the last try has passed
  svc,     \* the service's refresh: "idle", "reading" or "offering"
  scr,     \* the screen's refresh: "idle" or "reading"
  up,      \* the foreground service runs, for its own reasons
  open,    \* the app is in front
  paused,  \* you paused the download
  private, \* the download came from a private tab
  early,   \* a try ever started before its wait had passed
  pushed   \* the service ever gave a link to a download you had paused

vars == <<link, made, book, waited, svc, scr, up, open, paused, private, early, pushed>>

Most == 4 \* waits of 0, 2, 10 and 60 minutes; every later try waits 60 too
More(n) == IF n < Most THEN n + 1 ELSE Most

Init ==
  /\ link = "refused" /\ made = 0 /\ book = 0 /\ waited = TRUE
  /\ svc = "idle" /\ scr = "idle" /\ up = TRUE /\ open = FALSE
  /\ paused = FALSE /\ private \in BOOLEAN /\ early = FALSE /\ pushed = FALSE

Due == book = 0 \/ waited
Written == IF DESIGN = "recordLate" THEN book ELSE More(book)
AfterRead == IF DESIGN = "recordLate" /\ svc = "reading" THEN More(book) ELSE book

CountTry ==
  /\ made' = More(made) /\ waited' = FALSE
  /\ early' = (early \/ (made > 0 /\ ~waited))

ServiceReads ==
  /\ up /\ ~open /\ link = "refused" /\ ~paused /\ ~private /\ svc = "idle" /\ Due
  /\ (scr = "idle" \/ DESIGN = "noClaim")
  /\ svc' = "reading" /\ book' = Written /\ CountTry
  /\ UNCHANGED <<link, scr, up, open, paused, private, pushed>>

ScreenReads ==
  /\ open /\ link = "refused" /\ scr = "idle" /\ Due
  /\ (svc = "idle" \/ DESIGN = "noClaim")
  /\ scr' = "reading" /\ book' = More(book) /\ CountTry
  /\ UNCHANGED <<link, svc, up, open, paused, private, pushed>>

\* Your tap needs no wait. It stops the service's read, but not a link the engine is already checking.
YouTapUpdate ==
  /\ open /\ link = "refused" /\ scr = "idle"
  /\ (svc # "offering" \/ DESIGN = "noClaim")
  /\ scr' = "reading"
  /\ svc' = IF DESIGN = "noClaim" THEN svc ELSE "idle"
  /\ UNCHANGED <<link, made, book, waited, up, open, paused, private, early, pushed>>

ServiceOffers ==
  /\ svc = "reading" /\ link = "refused" /\ (~paused \/ DESIGN = "noRecheck")
  /\ svc' = "offering" /\ book' = AfterRead /\ pushed' = (pushed \/ paused)
  /\ UNCHANGED <<link, made, waited, scr, up, open, paused, private, early>>

ServiceGivesUp ==
  /\ svc = "reading" /\ svc' = "idle" /\ book' = AfterRead
  /\ UNCHANGED <<link, made, waited, scr, up, open, paused, private, early, pushed>>

ServiceEnds ==
  /\ svc = "offering" /\ svc' = "idle" /\ link' \in {link, "good"}
  /\ UNCHANGED <<made, book, waited, scr, up, open, paused, private, early, pushed>>

ScreenEnds ==
  /\ scr = "reading" /\ scr' = "idle" /\ link' \in {link, "good"}
  /\ UNCHANGED <<made, book, waited, svc, up, open, paused, private, early, pushed>>

WaitPasses == ~waited /\ waited' = TRUE
  /\ UNCHANGED <<link, made, book, svc, scr, up, open, paused, private, early, pushed>>

\* A link can also be refused again with no byte saved: then the count stays.
BytesArrive ==
  /\ link = "good" /\ made' = 0 /\ book' = 0 /\ waited' = TRUE
  /\ UNCHANGED <<link, svc, scr, up, open, paused, private, early, pushed>>

SiteRefuses ==
  /\ link = "good" /\ link' = "refused"
  /\ UNCHANGED <<made, book, waited, svc, scr, up, open, paused, private, early, pushed>>

YouPauseOrResume ==
  /\ paused' = ~paused
  /\ UNCHANGED <<link, made, book, waited, svc, scr, up, open, private, early, pushed>>

YouOpenOrLeave ==
  /\ open' = ~open
  /\ UNCHANGED <<link, made, book, waited, svc, scr, up, paused, private, early, pushed>>

ServiceStarts == ~up /\ up' = TRUE
  /\ UNCHANGED <<link, made, book, waited, svc, scr, open, paused, private, early, pushed>>

ServiceStops ==
  /\ up /\ up' = FALSE /\ book' = AfterRead
  /\ svc' = IF svc = "reading" THEN "idle" ELSE svc
  /\ UNCHANGED <<link, made, waited, scr, open, paused, private, early, pushed>>

\* A private download keeps its count in memory only, so a new session starts it again, on the screen only.
AndroidClosesMaglev ==
  /\ svc' = "idle" /\ scr' = "idle" /\ up' = FALSE /\ open' = FALSE
  /\ book' = IF private THEN 0 ELSE book
  /\ made' = IF private THEN 0 ELSE made
  /\ UNCHANGED <<link, waited, paused, private, early, pushed>>

Next ==
  \/ ServiceReads \/ ScreenReads \/ YouTapUpdate \/ ServiceOffers \/ ServiceGivesUp \/ ServiceEnds \/ ScreenEnds
  \/ WaitPasses \/ BytesArrive \/ SiteRefuses \/ YouPauseOrResume \/ YouOpenOrLeave
  \/ ServiceStarts \/ ServiceStops \/ AndroidClosesMaglev

Spec == Init /\ [][Next]_vars

TypeOK ==
  /\ link \in {"refused", "good"} /\ made \in 0..Most /\ book \in 0..Most /\ waited \in BOOLEAN
  /\ svc \in {"idle", "reading", "offering"} /\ scr \in {"idle", "reading"}
  /\ up \in BOOLEAN /\ open \in BOOLEAN /\ paused \in BOOLEAN /\ private \in BOOLEAN
  /\ early \in BOOLEAN /\ pushed \in BOOLEAN

OneOwner == svc = "idle" \/ scr = "idle"
WaitsKept == ~early
PauseKept == ~pushed
PrivateOnScreenOnly == private => svc = "idle"
ReadsUnderService == svc = "reading" => up
=============================================================================
