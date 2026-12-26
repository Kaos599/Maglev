----------------------------- MODULE SiteChecks -----------------------------
(* Some search sources sit behind a Cloudflare check. You pass it in a web page
   inside Maglev, and the search then goes out again through another part of the
   app. Some sites refuse that part whatever you pass, and some refuse it now and
   then: any site here may ask for its check, or answer, at any moment. The
   question: does Maglev ever send you round and round, does it stay honest about
   which sources still need the check, and is there always a way back? *)
EXTENDS Naturals

CONSTANTS
  Sources,      \* sources that can sit behind a check, e.g. {"a", "b"}
  MaxTaps,      \* taps on Fix (Search) and on ? (Settings) together
  MaxSearches,  \* searches you run
  DESIGN        \* "once" is the shipped design; the others are explained in README.md

VARIABLES
  last,      \* what the newest search last heard from each source
  pass,      \* the pass Maglev holds: "none", "new" (nothing answered with it yet), "stale" (still nothing after
             \* half an hour, when Cloudflare no longer takes it) or "worked"
  refused,   \* sources Maglev remembers as refusing it after the check; in memory
  told,      \* sources whose site really did refuse a request carrying a pass that was still good, since they last
             \* answered or asked from another of their sites, or you cleared the passes
  marked,    \* sources with the "Needs a quick check" mark; saved
  behind,    \* sources whose last word was a check, not an answer
  sheet,     \* the source whose check is open, or "none"
  chain,     \* TRUE while one tap on Fix goes on to the next source
  opened,    \* how often each source's check opened since the last tap
  requests,  \* searches still out, one record per source
  taps, searches,
  bad        \* TRUE once a check opened for a source that had refused a new pass

vars == <<last, pass, refused, told, marked, behind, sheet, chain, opened, requests, taps, searches, bad>>

\* had: the pass a request took with it ("old" once a newer one replaced it).
\* shown: whether a screen still waits for the answer. A newer search takes over from an older one.
Requests == [src: Sources, had: {"none", "new", "stale", "worked", "old"}, shown: BOOLEAN]

TypeOK ==
  /\ last \in [Sources -> {"none", "check", "answered", "quiet"}]
  /\ pass \in [Sources -> {"none", "new", "stale", "worked"}]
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
  /\ UNCHANGED <<last, pass, refused, told, marked, behind, requests, searches>>

\* Fix in Search goes through every source that needs a check; ? in Settings opens the one you tapped.
TapFix(s) == Fixable(s) /\ Open(s, TRUE)
TapCheck(s) == s \in marked /\ ~StopsFor(s) /\ Open(s, FALSE)

Close ==
  /\ sheet # "none"
  /\ sheet' = "none"
  /\ chain' = FALSE
  /\ UNCHANGED <<last, pass, refused, told, marked, behind, opened, requests, taps, searches, bad>>

\* Settings shows "Clear robot-check passes" while there is something it would clear.
ClearShown ==
  \/ \E s \in Sources : pass[s] # "none"
  \/ DESIGN # "passOnlyClear" /\ refused # {}

\* You clear the passes, and with them what Maglev remembers about refusals: you will be asked again.
Clear ==
  /\ sheet = "none"
  /\ ClearShown
  /\ pass' = [s \in Sources |-> "none"]
  /\ refused' = {}
  /\ told' = {}
  /\ requests' = {IF r.had # "none" THEN [r EXCEPT !.had = "old"] ELSE r : r \in requests}
  /\ UNCHANGED <<last, marked, behind, sheet, chain, opened, taps, searches, bad>>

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
  /\ UNCHANGED <<last, refused, told, behind, taps, searches>>

\* Half an hour goes by and nothing has answered with the pass: every try had no connection, or none was made.
Age(s) ==
  /\ pass[s] = "new"
  /\ pass' = [pass EXCEPT ![s] = "stale"]
  /\ requests' = {IF r.src = s /\ r.had = "new" THEN [r EXCEPT !.had = "stale"] ELSE r : r \in requests}
  /\ UNCHANGED <<last, refused, told, marked, behind, sheet, chain, opened, taps, searches, bad>>

\* A new search asks every source. Nobody waits for the older one's answers any more, but they still arrive.
NewSearch ==
  /\ sheet = "none"
  /\ searches < MaxSearches
  /\ searches' = searches + 1
  /\ last' = [s \in Sources |-> "none"]
  /\ requests' = {[r EXCEPT !.shown = FALSE] : r \in requests}
                   \cup {[src |-> s, had |-> pass[s], shown |-> TRUE] : s \in Sources}
  /\ UNCHANGED <<pass, refused, told, marked, behind, sheet, chain, opened, taps, bad>>

Unsettled == {"new", "stale"}

\* The first word on a pass settles it for every request that took it along.
Settled(r, word) ==
  {IF q.src = r.src /\ q.had \in Unsettled THEN [q EXCEPT !.had = word] ELSE q : q \in requests \ {r}}

\* The first answer to a request made while nothing had answered with the pass yet.
FirstWord(r) == r.had \in Unsettled /\ pass[r.src] = r.had

\* The site answers with a check. It may do that whatever it did before. carried: whether this very request had the pass.
\* A source has several addresses, and a pass is only good for the site it was given on, so a request that ended up at
\* another one went without. elsewhere: the check comes from another site than the one that refused, so it is that
\* site's own, and the refusal says nothing about it.
Check(r, carried, elsewhere) ==
  LET s == r.src
      refusal == carried /\ FirstWord(r) /\ r.had = "new"
      noted == CASE DESIGN = "expiredCounts" -> carried
                 [] DESIGN = "shownOnly" -> refusal /\ r.shown
                 [] DESIGN = "oldPassCounts" -> carried /\ FirstWord(r)
                 [] DESIGN = "anyRequest" -> FirstWord(r) /\ r.had = "new"
                 [] OTHER -> refusal
      stays == IF elsewhere /\ DESIGN # "stickyRefusal" THEN refused \ {s} ELSE refused
  IN /\ carried => r.had # "none"
     /\ elsewhere => ~carried
     /\ requests' = IF carried /\ FirstWord(r) THEN Settled(r, "old") ELSE requests \ {r}
     /\ told' = IF refusal THEN told \cup {s} ELSE IF elsewhere THEN told \ {s} ELSE told
     /\ refused' = IF noted THEN refused \cup {s} ELSE stays
     /\ pass' = IF carried /\ r.had = pass[s] THEN [pass EXCEPT ![s] = "none"] ELSE pass
     /\ last' = IF r.shown THEN [last EXCEPT ![s] = "check"] ELSE last
     /\ marked' = IF r.shown THEN marked \cup {s} ELSE marked
     /\ behind' = IF r.shown THEN behind \cup {s} ELSE behind
     /\ UNCHANGED <<sheet, chain, opened, taps, searches, bad>>

\* The site answers the search, with a pass or without one: it may have stopped asking.
Answer(r) ==
  LET s == r.src
  IN /\ requests' = IF FirstWord(r) THEN Settled(r, "worked") ELSE requests \ {r}
     /\ pass' = IF FirstWord(r) THEN [pass EXCEPT ![s] = "worked"] ELSE pass
     /\ told' = told \ {s}
     /\ refused' = refused \ {s}
     /\ last' = IF r.shown THEN [last EXCEPT ![s] = "answered"] ELSE last
     /\ marked' = IF r.shown THEN marked \ {s} ELSE marked
     /\ behind' = IF r.shown THEN behind \ {s} ELSE behind
     /\ UNCHANGED <<sheet, chain, opened, taps, searches, bad>>

\* No answer in time, or no connection. It says nothing about the pass.
Silence(r) ==
  /\ requests' = requests \ {r}
  /\ last' = IF r.shown THEN [last EXCEPT ![r.src] = "quiet"] ELSE last
  /\ UNCHANGED <<pass, refused, told, marked, behind, sheet, chain, opened, taps, searches, bad>>

Next ==
  \/ \E s \in Sources : TapFix(s) \/ TapCheck(s) \/ Age(s)
  \/ Close
  \/ Clear
  \/ Pass
  \/ NewSearch
  \/ \E r \in requests : (\E carried, elsewhere \in BOOLEAN : Check(r, carried, elsewhere)) \/ Answer(r) \/ Silence(r)
  \/ (sheet = "none" /\ requests = {} /\ UNCHANGED vars)

Spec == Init /\ [][Next]_vars /\ WF_vars(Pass)

\* One tap opens each source's check at most once.
OncePerTap == \A s \in Sources : opened[s] <= 1

\* After a source refused Maglev with a new pass, its check never opens again until the source answers or you clear the passes.
StopsAfterRefusal == ~bad

\* Maglev says a source refuses it only when it refused a request that carried a pass that was still good. A pass that ran
\* out, or one that stayed at home, says nothing.
RefusalIsReal == refused \subseteq told

\* A site may refuse once and take the next pass, and Maglev has no pass left by then. So as long as it remembers a
\* refusal, Settings has the row that forgets it.
WayBack == refused # {} => ClearShown

\* A source loses its mark by answering, not by the check being passed.
MarkHonest == behind \subseteq marked

\* Someone who passes every check that opens is done at some point.
FixEnds == (sheet # "none") ~> (sheet = "none")
=============================================================================
