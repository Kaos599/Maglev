---- MODULE LongStart ----
EXTENDS Naturals
CONSTANT Design

\* A start that outlasts the splash. now: 0 just started, 1 past fifteen seconds, 2 past a minute.
\* The first process may never finish starting. A restarted one does.
VARIABLES now, engine, life,
          newest,        \* the last link shared: 0 none, 1, 2
          stored, aged,  \* the link in the native store, and whether it is past the one-minute limit
          kept,          \* the app saw that link and asked the store to hold it
          opened, wrong, \* links opened, and whether an older one opened or replaced a newer one
          offer          \* what a waiting screen shows: none, calm, restart
vars == <<now, engine, life, newest, stored, aged, kept, opened, wrong, offer>>

Init == /\ now = 0 /\ engine = "starting" /\ life = 1 /\ newest = 0 /\ stored = 0
        /\ aged = FALSE /\ kept = FALSE /\ opened = {} /\ wrong = FALSE /\ offer = "none"

Shown(t) == IF t = 0 THEN "none"
            ELSE IF t = 1 THEN (IF Design = "alarmEarly" THEN "restart" ELSE "calm")
            ELSE IF Design = "textOnly" THEN "calm" ELSE "restart"

\* Maglev is in front, so it looks at a new link well inside the minute the store allows: it keeps the link during the
\* start, and takes it once ready. The rejected design looks only once ready.
Tick == /\ now < 2 /\ ~(stored # 0 /\ ~kept /\ (engine = "ready" \/ Design # "expire"))
        /\ now' = now + 1
        /\ aged' = (stored # 0)
        /\ offer' = IF engine = "starting" THEN Shown(now + 1) ELSE offer
        /\ UNCHANGED <<engine, life, newest, stored, kept, opened, wrong>>

Share == /\ newest < 2 /\ newest' = newest + 1
         /\ IF Design = "holdFirst" /\ kept
               THEN /\ wrong' = TRUE /\ UNCHANGED <<stored, aged, kept>>
               ELSE /\ stored' = newest + 1 /\ aged' = FALSE /\ kept' = FALSE /\ UNCHANGED wrong
         /\ UNCHANGED <<now, engine, life, opened, offer>>

Keep == /\ engine = "starting" /\ stored # 0 /\ ~kept /\ ~aged /\ Design # "expire"
        /\ kept' = TRUE
        /\ UNCHANGED <<now, engine, life, newest, stored, aged, opened, wrong, offer>>

\* The reply can come at any time, also long after the restart was offered.
Ready == /\ engine = "starting" /\ engine' = "ready"
         /\ offer' = IF Design = "sticky" THEN offer ELSE "none"
         /\ UNCHANGED <<now, life, newest, stored, aged, kept, opened, wrong>>

\* Taking empties the store first, so a link opens once.
Take == /\ engine = "ready" /\ stored # 0
        /\ opened' = IF aged /\ ~kept THEN opened ELSE opened \cup {stored}
        /\ wrong' = (wrong \/ stored # newest \/ stored \in opened)
        /\ stored' = 0 /\ aged' = FALSE /\ kept' = FALSE
        /\ UNCHANGED <<now, engine, life, newest, offer>>

\* The person takes the offer. The link is on disk, and a fresh start allows it ten minutes.
Restart == /\ engine = "starting" /\ offer = "restart" /\ life = 1
           /\ life' = 2 /\ now' = 0 /\ offer' = "none" /\ aged' = FALSE /\ kept' = FALSE
           /\ UNCHANGED <<engine, newest, stored, opened, wrong>>

Next == Tick \/ Share \/ Keep \/ Ready \/ Take \/ Restart
Spec == Init /\ [][Next]_vars /\ WF_vars(Tick) /\ WF_vars(Keep) /\ WF_vars(Take) /\ WF_vars(Restart)
        /\ WF_vars(life = 2 /\ Ready)

CalmFirst == (engine = "starting" /\ offer = "restart") => now = 2
WayOut == (engine = "starting" /\ now = 2) => offer = "restart"
OfferClears == engine = "ready" => offer = "none"
NewestOnce == ~wrong
\* An empty store means the last link opened: none is dropped for its age.
ShareKept == (newest # 0 /\ stored = 0) => newest \in opened
Recovers == <>(engine = "ready") /\ (newest # 0 ~> newest \in opened)
====
