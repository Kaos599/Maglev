----------------------------- MODULE SiteChecks -----------------------------
(* Some search sources sit behind a Cloudflare check. You pass it in a web page
   inside Maglev, and the search then goes out again through another part of the
   app. Some sites refuse that part whatever you pass. The question here: does
   Maglev ever send you round and round, and does it stay honest about which
   sources still need the check? *)
EXTENDS Naturals

CONSTANTS
  Sources,      \* sources that can sit behind a check, e.g. {"a", "b"}
  MaxTaps,      \* taps on Fix (Search) and on ? (Settings) together
  MaxSearches,  \* searches you run
  DESIGN        \* "once" is the shipped design; the others are explained in README.md

VARIABLES
  refusing,  \* sites that refuse Maglev's searches even after the check; fixed at the start
  last,      \* what the newest search last heard from each source
  pass,      \* the pass Maglev holds: "none", "new" (nothing answered with it yet) or "worked"
  refused,   \* sources Maglev remembers as refusing it after the check; in memory
  told,      \* sources that really did refuse a new pass since they last answered
  marked,    \* sources with the "Needs a quick check" mark; saved
  behind,    \* sources whose last word was a check, not an answer
  sheet,     \* the source whose check is open, or "none"
  chain,     \* TRUE while one tap on Fix goes on to the next source
  opened,    \* how often each source's check opened since the last tap
  requests,  \* searches still out, one record per source
  taps, searches,
  bad        \* TRUE once a check opened for a source that had refused a new pass

vars == <<refusing, last, pass, refused, told, marked, behind, sheet, chain, opened, requests, taps, searches, bad>>

\* had: the pass a request took with it ("old" once a newer one replaced it).
\* shown: whether a screen still waits for the answer. A newer search takes over from an older one.
Requests == [src: Sources, had: {"none", "new", "worked", "old"}, shown: BOOLEAN]

TypeOK ==
  /\ refusing \subseteq Sources
  /\ last \in [Sources -> {"none", "check", "answered", "quiet"}]
  /\ pass \in [Sources -> {"none", "new", "worked"}]
  /\ refused \subseteq Sources
  /\ told \subseteq Sources
  /\ marked \subseteq Sources
  /\ behind \subseteq Sources
  /\ sheet \in Sources \cup {"none"}
  /\ chain \in BOOLEAN
  /\ opened \in [Sources -> 0..2]
  /\ requests \subseteq Requests
  /\ taps \in 0..MaxTaps
  /\ searches \in 0..MaxSearches
  /\ bad \in BOOLEAN

Init ==
  /\ refusing \in SUBSET Sources
  /\ last = [s \in Sources |-> "none"]
  /\ pass = [s \in Sources |-> "none"]
  /\ refused = {}
  /\ told = {}
  /\ marked = {}
  /\ behind = {}
  /\ sheet = "none"
  /\ chain = FALSE
  /\ opened = [s \in Sources |-> 0]
  /\ requests = {}
  /\ taps = 0
  /\ searches = 0
  /\ bad = FALSE

\* The code before this model kept no list of refusals.
Remembers == DESIGN \notin {"today", "noMemory"}
StopsFor(s) == Remembers /\ s \in refused

\* Search offers Fix for a source whose last answer was a check, unless it refused Maglev after one.
Fixable(s) ==
  /\ last[s] = "check"
  /\ ~ \E r \in requests : r.src = s /\ r.shown
  /\ ~StopsFor(s)

Open(s, more) ==
  /\ sheet = "none"
  /\ taps < MaxTaps
  /\ sheet' = s
  /\ chain' = more
  /\ opened' = [x \in Sources |-> IF x = s THEN 1 ELSE 0]
  /\ taps' = taps + 1
  /\ bad' = (bad \/ s \in told)
  /\ UNCHANGED <<refusing, last, pass, refused, told, marked, behind, requests, searches>>

\* Fix in Search goes through every source that needs a check; ? in Settings opens the one you tapped.
TapFix(s) == Fixable(s) /\ Open(s, TRUE)
TapCheck(s) == s \in marked /\ ~StopsFor(s) /\ Open(s, FALSE)

Close ==
  /\ sheet # "none"
  /\ sheet' = "none"
  /\ chain' = FALSE
  /\ UNCHANGED <<refusing, last, pass, refused, told, marked, behind, opened, requests, taps, searches, bad>>

\* Which sources one tap on Fix may open after s.
Following(s) ==
  {x \in Sources \ {s} : chain /\ Fixable(x) /\ (DESIGN = "today" \/ opened[x] = 0)}

\* You pass the check. The source is asked again at once, and the next check opens over that.
Pass ==
  /\ sheet # "none"
  /\ LET s == sheet
         next == Following(s)
     IN /\ pass' = [pass EXCEPT ![s] = "new"]
        /\ requests' = {IF r.src = s /\ r.had # "none" THEN [r EXCEPT !.had = "old"] ELSE r : r \in requests}
                         \cup {[src |-> s, had |-> "new", shown |-> TRUE]}
        /\ marked' = IF DESIGN = "clearOnPass" THEN marked \ {s} ELSE marked
        /\ IF next = {}
             THEN /\ sheet' = "none"
                  /\ chain' = FALSE
                  /\ UNCHANGED <<opened, bad>>
             ELSE \E x \in next :
                  /\ sheet' = x
                  /\ opened' = [opened EXCEPT ![x] = IF @ < 2 THEN @ + 1 ELSE @]
                  /\ bad' = (bad \/ x \in told)
                  /\ UNCHANGED chain
  /\ UNCHANGED <<refusing, last, refused, told, behind, taps, searches>>

\* A new search asks every source. Nobody waits for the older one's answers any more, but they still arrive.
NewSearch ==
  /\ sheet = "none"
  /\ searches < MaxSearches
  /\ searches' = searches + 1
  /\ last' = [s \in Sources |-> "none"]
  /\ requests' = {[r EXCEPT !.shown = FALSE] : r \in requests}
                   \cup {[src |-> s, had |-> pass[s], shown |-> TRUE] : s \in Sources}
  /\ UNCHANGED <<refusing, pass, refused, told, marked, behind, sheet, chain, opened, taps, bad>>

\* The first word on a new pass settles it for every request that took it along.
Settled(r, word) ==
  {IF q.src = r.src /\ q.had = "new" THEN [q EXCEPT !.had = word] ELSE q : q \in requests \ {r}}

\* The first answer to a request that took a new pass along.
FirstWord(r) == r.had = "new" /\ pass[r.src] = "new"

\* The site answers with a check. It does that without a pass, with one that ran out, and always when it refuses Maglev.
Check(r) ==
  LET s == r.src
      noted == CASE DESIGN = "expiredCounts" -> r.had # "none"
                 [] DESIGN = "shownOnly" -> FirstWord(r) /\ r.shown
                 [] OTHER -> FirstWord(r)
  IN /\ s \in refusing \/ r.had # "new"
     /\ requests' = IF FirstWord(r) THEN Settled(r, "old") ELSE requests \ {r}
     /\ told' = IF FirstWord(r) THEN told \cup {s} ELSE told
     /\ refused' = IF noted THEN refused \cup {s} ELSE refused
     /\ pass' = IF r.had = pass[s] THEN [pass EXCEPT ![s] = "none"] ELSE pass
     /\ last' = IF r.shown THEN [last EXCEPT ![s] = "check"] ELSE last
     /\ marked' = IF r.shown THEN marked \cup {s} ELSE marked
     /\ behind' = IF r.shown THEN behind \cup {s} ELSE behind
     /\ UNCHANGED <<refusing, sheet, chain, opened, taps, searches, bad>>

\* The site answers the search.
Answer(r) ==
  LET s == r.src
  IN /\ s \notin refusing
     /\ r.had # "none"
     /\ requests' = IF FirstWord(r) THEN Settled(r, "worked") ELSE requests \ {r}
     /\ pass' = IF FirstWord(r) THEN [pass EXCEPT ![s] = "worked"] ELSE pass
     /\ told' = told \ {s}
     /\ refused' = refused \ {s}
     /\ last' = IF r.shown THEN [last EXCEPT ![s] = "answered"] ELSE last
     /\ marked' = IF r.shown THEN marked \ {s} ELSE marked
     /\ behind' = IF r.shown THEN behind \ {s} ELSE behind
     /\ UNCHANGED <<refusing, sheet, chain, opened, taps, searches, bad>>

\* No answer in time, or no connection. It says nothing about the pass.
Silence(r) ==
  /\ requests' = requests \ {r}
  /\ last' = IF r.shown THEN [last EXCEPT ![r.src] = "quiet"] ELSE last
  /\ UNCHANGED <<refusing, pass, refused, told, marked, behind, sheet, chain, opened, taps, searches, bad>>

Next ==
  \/ \E s \in Sources : TapFix(s) \/ TapCheck(s)
  \/ Close
  \/ Pass
  \/ NewSearch
  \/ \E r \in requests : Check(r) \/ Answer(r) \/ Silence(r)
  \/ (sheet = "none" /\ requests = {} /\ UNCHANGED vars)

Spec == Init /\ [][Next]_vars /\ WF_vars(Pass)

\* One tap opens each source's check at most once.
OncePerTap == \A s \in Sources : opened[s] <= 1

\* After a source refused Maglev with a new pass, its check never opens again until the source answers.
StopsAfterRefusal == ~bad

\* Maglev says a source refuses it only when it does. A pass that ran out is not a refusal.
RefusalIsReal == refused \subseteq refusing

\* A source loses its mark by answering, not by the check being passed.
MarkHonest == behind \subseteq marked

\* Someone who passes every check that opens is done at some point.
FixEnds == (sheet # "none") ~> (sheet = "none")
=============================================================================
