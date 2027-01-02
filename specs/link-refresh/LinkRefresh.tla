---------------------------- MODULE LinkRefresh ----------------------------
(* One video-site download whose link was refused. Its page is read again for a *)
(* fresh link by the service while no screen is open, or by the screen. When    *)
(* nothing else needs the service, it stays up for one try and then ends.       *)
EXTENDS Naturals

CONSTANT DESIGN \* "shipped", "recordLate", "noClaim", "noRecheck" or "holdForever"

VARIABLES
  link,    \* "refused" while the download waits for a link, "good" once it took one
  made,    \* tries really made since the last new byte; no design can read it
  book,    \* tries the next start counts (on disk, except for a private download)
  waited,  \* the wait after the last try has passed
  svc,     \* the service's refresh: "idle", "reading" or "offering"
  scr,     \* the screen's refresh: "idle" or "reading"
  up,      \* the foreground service runs
  work,    \* something else needs the service
  open,    \* the app is in front
  paused,  \* you paused the download
  private, \* the download came from a private tab
  rule,    \* a rule (Wi-Fi only and the others) holds downloads
  ran,     \* the download was running under this service when the site refused its link
  hold,    \* the service may stay up for this try
  early,   \* a try ever started before its wait had passed
  pushed,  \* the service ever gave a link to a download that you had paused or a rule held
  kept     \* the service ever stayed up only to wait for a later try

vars == <<link, made, book, waited, svc, scr, up, work, open, paused, private, rule, ran, hold, early, pushed, kept>>

Most == 4 \* waits of 0, 2, 10 and 60 minutes; every later try waits 60 too
More(n) == IF n < Most THEN n + 1 ELSE Most

Init ==
  /\ link = "refused" /\ made = 0 /\ book = 0 /\ waited = TRUE
  /\ svc = "idle" /\ scr = "idle" /\ up = TRUE /\ work \in BOOLEAN /\ open = FALSE
  /\ paused = FALSE /\ private \in BOOLEAN /\ rule = FALSE
  /\ ran \in BOOLEAN /\ hold = (ran /\ ~private)
  /\ early = FALSE /\ pushed = FALSE /\ kept = FALSE

Due == book = 0 \/ waited
Written == IF DESIGN = "recordLate" THEN book ELSE More(book)
AfterRead == IF DESIGN = "recordLate" /\ svc = "reading" THEN More(book) ELSE book

\* The service may start a read for a download that waits.
MayRead ==
  /\ up /\ ~open /\ ~paused /\ ~private /\ ~rule /\ svc = "idle" /\ Due
  /\ (scr = "idle" \/ DESIGN = "noClaim")
CanRead == link = "refused" /\ MayRead

\* What the service stays up for besides its other work: a try that runs or can start now.
Held ==
  /\ hold /\ link = "refused" /\ ~paused /\ ~rule
  /\ (CanRead \/ svc # "idle" \/ (DESIGN = "holdForever" /\ ~open))
Needed == work \/ (link = "good" /\ ~paused)
CanStop == up /\ ~Needed /\ ~Held
AfterTry == IF DESIGN = "holdForever" THEN hold ELSE FALSE

CountTry ==
  /\ made' = More(made) /\ waited' = FALSE
  /\ early' = (early \/ (made > 0 /\ ~waited))

ServiceReads ==
  /\ CanRead
  /\ svc' = "reading" /\ book' = Written /\ hold' = ran /\ CountTry
  /\ UNCHANGED <<link, scr, up, work, open, paused, private, rule, ran, pushed, kept>>

ScreenReads ==
  /\ open /\ link = "refused" /\ scr = "idle" /\ Due
  /\ (svc = "idle" \/ DESIGN = "noClaim")
  /\ scr' = "reading" /\ book' = More(book) /\ CountTry
  /\ UNCHANGED <<link, svc, up, work, open, paused, private, rule, ran, hold, pushed, kept>>

\* Your tap needs no wait. It stops the service's read, but not a link the engine is already checking.
YouTapUpdate ==
  /\ open /\ link = "refused" /\ scr = "idle"
  /\ (svc # "offering" \/ DESIGN = "noClaim")
  /\ scr' = "reading"
  /\ svc' = IF DESIGN = "noClaim" THEN svc ELSE "idle"
  /\ UNCHANGED <<link, made, book, waited, up, work, open, paused, private, rule, ran, hold, early, pushed, kept>>

ServiceOffers ==
  /\ svc = "reading" /\ link = "refused" /\ ((~paused /\ ~rule) \/ DESIGN = "noRecheck")
  /\ svc' = "offering" /\ book' = AfterRead /\ pushed' = (pushed \/ paused \/ rule)
  /\ UNCHANGED <<link, made, waited, scr, up, work, open, paused, private, rule, ran, hold, early, kept>>

ServiceGivesUp ==
  /\ svc = "reading" /\ svc' = "idle" /\ book' = AfterRead /\ hold' = AfterTry
  /\ UNCHANGED <<link, made, waited, scr, up, work, open, paused, private, rule, ran, early, pushed, kept>>

ServiceEnds ==
  /\ svc = "offering" /\ svc' = "idle" /\ link' \in {link, "good"} /\ hold' = AfterTry
  /\ UNCHANGED <<made, book, waited, scr, up, work, open, paused, private, rule, ran, early, pushed, kept>>

ScreenEnds ==
  /\ scr = "reading" /\ scr' = "idle" /\ link' \in {link, "good"}
  /\ UNCHANGED <<made, book, waited, svc, up, work, open, paused, private, rule, ran, hold, early, pushed, kept>>

\* Minutes pass. A read that can start and a service that can stop take seconds, so both happen first.
WaitPasses ==
  /\ ~CanRead /\ ~CanStop
  /\ waited' = TRUE /\ kept' = (kept \/ (up /\ ~Needed /\ svc = "idle"))
  /\ UNCHANGED <<link, made, book, svc, scr, up, work, open, paused, private, rule, ran, hold, early, pushed>>

\* A try holds the service for a few minutes at most, whatever became of it.
HoldRunsOut ==
  /\ hold /\ DESIGN # "holdForever" /\ hold' = FALSE
  /\ UNCHANGED <<link, made, book, waited, svc, scr, up, work, open, paused, private, rule, ran, early, pushed, kept>>

\* A link can also be refused again with no byte saved: then the count stays.
BytesArrive ==
  /\ link = "good" /\ made' = 0 /\ book' = 0 /\ waited' = TRUE
  /\ UNCHANGED <<link, svc, scr, up, work, open, paused, private, rule, ran, hold, early, pushed, kept>>

SiteRefuses ==
  /\ link = "good" /\ link' = "refused"
  /\ ran' = (up /\ ~paused) /\ hold' = MayRead
  /\ UNCHANGED <<made, book, waited, svc, scr, up, work, open, paused, private, rule, early, pushed, kept>>

YouPauseOrResume ==
  /\ paused' = ~paused
  /\ UNCHANGED <<link, made, book, waited, svc, scr, up, work, open, private, rule, ran, hold, early, pushed, kept>>

YouOpenOrLeave ==
  /\ open' = ~open
  /\ UNCHANGED <<link, made, book, waited, svc, scr, up, work, paused, private, rule, ran, hold, early, pushed, kept>>

RuleStartsOrEnds ==
  /\ rule' = ~rule
  /\ UNCHANGED <<link, made, book, waited, svc, scr, up, work, open, paused, private, ran, hold, early, pushed, kept>>

OtherWorkComesOrGoes ==
  /\ work' = ~work
  /\ UNCHANGED <<link, made, book, waited, svc, scr, up, open, paused, private, rule, ran, hold, early, pushed, kept>>

\* A download that waits for a link is no reason to start the service.
ServiceStarts == ~up /\ Needed /\ up' = TRUE
  /\ UNCHANGED <<link, made, book, waited, svc, scr, work, open, paused, private, rule, ran, hold, early, pushed, kept>>

\* With nothing left to do, or because you stop Maglev.
ServiceStops ==
  /\ up /\ up' = FALSE /\ book' = AfterRead /\ ran' = FALSE /\ hold' = FALSE
  /\ svc' = IF svc = "reading" THEN "idle" ELSE svc
  /\ UNCHANGED <<link, made, waited, scr, work, open, paused, private, rule, early, pushed, kept>>

\* A private download keeps its count in memory only, so a new session starts it again, on the screen only.
AndroidClosesMaglev ==
  /\ svc' = "idle" /\ scr' = "idle" /\ up' = FALSE /\ open' = FALSE /\ ran' = FALSE /\ hold' = FALSE
  /\ book' = IF private THEN 0 ELSE book
  /\ made' = IF private THEN 0 ELSE made
  /\ UNCHANGED <<link, waited, work, paused, private, rule, early, pushed, kept>>

Next ==
  \/ ServiceReads \/ ScreenReads \/ YouTapUpdate \/ ServiceOffers \/ ServiceGivesUp \/ ServiceEnds \/ ScreenEnds
  \/ WaitPasses \/ HoldRunsOut \/ BytesArrive \/ SiteRefuses \/ YouPauseOrResume \/ YouOpenOrLeave
  \/ RuleStartsOrEnds \/ OtherWorkComesOrGoes \/ ServiceStarts \/ ServiceStops \/ AndroidClosesMaglev

Spec == Init /\ [][Next]_vars

TypeOK ==
  /\ link \in {"refused", "good"} /\ made \in 0..Most /\ book \in 0..Most /\ waited \in BOOLEAN
  /\ svc \in {"idle", "reading", "offering"} /\ scr \in {"idle", "reading"}
  /\ up \in BOOLEAN /\ work \in BOOLEAN /\ open \in BOOLEAN /\ paused \in BOOLEAN /\ private \in BOOLEAN
  /\ rule \in BOOLEAN /\ ran \in BOOLEAN /\ hold \in BOOLEAN
  /\ early \in BOOLEAN /\ pushed \in BOOLEAN /\ kept \in BOOLEAN

OneOwner == svc = "idle" \/ scr = "idle"
WaitsKept == ~early
PauseKept == ~pushed
PrivateOnScreenOnly == private => svc = "idle"
ReadsUnderService == svc = "reading" => up
NeverKeptForAWait == ~kept
=============================================================================
