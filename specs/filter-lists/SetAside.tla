------------------------------ MODULE SetAside ------------------------------
(* The lists set aside at start: which one is compiled next, and when.

   When the APK's texts take over at start (FilterLists.tla, ToFloor), the
   switched-on lists the APK doesn't carry are set aside. They stay on and are
   compiled again beside the engine in use. Each such compile holds the rules
   of every list, so one list too big for this phone fails the whole compile,
   or takes Maglev down with it, and nobody can tell which list it was.

   FilterLists.tla has one such list, which is enough for its own rules (it
   stays on, and never holds back an update). A second list in there would
   make it too big to check on every pull request, so the choice between
   several lists has this small model of its own:
     "small"  fits on this phone beside the lists in the APK;
     "big"    never does, alone or with others.

   After two compiles that didn't finish, the lists go one at a time, and each
   waits longer after every further one. A compile cut off because you left
   Maglev is not counted, but its lists wait an hour and go one at a time from
   then on: your visits may all be shorter than a compile with "big" in it, and
   one with "small" alone may still fit. "Update now" asks for every list,
   whatever the wait, the battery or the link. A day here is one step of the
   wait: 1 stands for the first wait (a day), 2 for the longest (30 days). *)

EXTENDS Naturals, FiniteSets

CONSTANT
  DESIGN      \* "chosen" (SetAside.cfg) or a rejected design named by its .cfg

Lists    == {"small", "big"}
MaxTries == 3   \* unfinished compiles counted; the wait doesn't grow past this
MaxRest  == 2   \* the longest wait

VARIABLES
  aside,      \* the lists set aside: on, and not in the engine in use
  text,       \* each one's text: "good", "bad" (the engine refuses it, or a canary fails) or "none" (lost: it needs a download)
  tries,      \* compiles of each list that didn't finish since it was last in use (saved)
  rested,     \* how long ago each list's last such compile was (saved, as the time its wait ends)
  asked,      \* lists Update now was tapped for, with no compile since (lost when Maglev closes)
  job,        \* the lists being compiled now; none: {}
  last,       \* the lists of the compile before this one
  phone,      \* "fine", "low" (low battery) or "metered" (a link that costs money)
  luck,       \* ghost: how many more times something other than the lists may stop a compile without "big" in it (bounded, or no list could promise to come back)
  cut         \* each list's last compile was cut off: "hour" (less than an hour ago), "past" (longer ago) or "no" (saved with the time its wait ends)

vars == <<aside, text, tries, rested, asked, job, last, phone, luck, cut>>

TypeOK ==
  /\ aside \subseteq Lists /\ asked \subseteq Lists /\ job \subseteq aside /\ last \subseteq Lists
  /\ text \in [Lists -> {"good", "bad", "none"}]
  /\ tries \in [Lists -> 0..MaxTries] /\ rested \in [Lists -> 0..MaxRest]
  /\ phone \in {"fine", "low", "metered"} /\ luck \in 0..1
  /\ cut \in [Lists -> {"no", "hour", "past"}]

Init ==
  /\ aside = Lists
  /\ text \in [Lists -> {"good", "bad", "none"}]
  /\ tries = [l \in Lists |-> 0]
  /\ rested = [l \in Lists |-> MaxRest]
  /\ asked = {}
  /\ job = {}
  /\ last = {}
  /\ phone = "fine"
  /\ luck = 1
  /\ cut = [l \in Lists |-> "no"]

\* The wait after n unfinished compiles. The first one may have been bad luck,
\* so the next start tries again. "daily" (the code before this rule) never
\* waits longer than a day.
LongerWait(n) == IF n < 2 THEN 0 ELSE n - 1
Wait(n) == IF DESIGN = "daily" /\ n >= 2 THEN 1 ELSE LongerWait(n)

\* A compile nobody asked for doesn't run on a low battery, and one that needs
\* a download waits for a link that costs nothing. "anyPhone" (the code before
\* this rule) doesn't look.
PhoneCan(l) == phone # "low" /\ (text[l] = "none" => phone # "metered")

Ready ==
  {l \in aside : l \in asked \/ (rested[l] >= Wait(tries[l]) /\ cut[l] # "hour" /\ (DESIGN = "anyPhone" \/ PhoneCan(l)))}

\* The list has had a wait: after two failures, a refusal or a cut-off. "byCount"
\* (the code before this rule) looks at the counted failures only.
HadWait(l) == tries[l] >= 2 \/ (DESIGN # "byCount" /\ cut[l] # "no")

\* What may be compiled now. Together at first: it is one compile instead of
\* several. Once one of them has had a wait, one at a time, and never the one
\* just tried while another is ready. (The code takes the one whose wait ended
\* first, and goes on to the next when it fails.) "allTogether" (the code
\* before this rule) always takes them all.
Picks ==
  IF DESIGN = "allTogether" \/ \A l \in Ready : ~HadWait(l)
    THEN {Ready}
    ELSE {{l} : l \in (IF Ready \ last # {} THEN Ready \ last ELSE Ready)}

\* An engine is in use and nothing else runs: at a start, after a download or
\* an update, when Maglev comes back on screen, or right after the one before.
Start(s) ==
  /\ job = {}
  /\ Ready # {}
  /\ s \in Picks
  /\ job' = s
  /\ last' = s
  /\ asked' = asked \ s
  /\ UNCHANGED <<aside, text, tries, rested, phone, luck, cut>>

UpdateNow ==
  /\ job = {}
  /\ asked # aside
  /\ asked' = aside
  /\ UNCHANGED <<aside, text, tries, rested, job, last, phone, luck, cut>>

\* The compile goes live, and its lists are in use again.
Live ==
  /\ job # {}
  /\ "big" \notin job
  /\ \A l \in job : text[l] # "bad"
  /\ aside' = aside \ job
  /\ job' = {}
  /\ cut' = [l \in Lists |-> IF l \in job THEN "no" ELSE cut[l]]
  /\ UNCHANGED <<text, tries, rested, asked, last, phone, luck>>

\* The compile runs out of time or takes Maglev down with it: counted for every
\* list in it. (The code counts as the compile starts and saves that at once,
\* so a start after a kill finds it counted.)
Fails ==
  /\ job # {}
  /\ IF "big" \in job THEN UNCHANGED luck ELSE luck > 0 /\ luck' = luck - 1
  /\ tries' = [l \in Lists |-> IF l \in job /\ tries[l] < MaxTries THEN tries[l] + 1 ELSE tries[l]]
  /\ rested' = [l \in Lists |-> IF l \in job THEN 0 ELSE rested[l]]
  /\ \E closed \in BOOLEAN : asked' = IF closed THEN {} ELSE asked
  /\ job' = {}
  /\ cut' = [l \in Lists |-> IF l \in job THEN "no" ELSE cut[l]]
  /\ UNCHANGED <<aside, text, last, phone>>

\* The engine refuses a text, or a canary fails with it. Alone, the list is
\* known, and its text goes: the next try downloads a new one. Together, each
\* keeps its text and is tried alone from now on. "throwsAll" (the code before
\* this rule) drops the text of every list in the compile.
Refused ==
  /\ job # {}
  /\ \E l \in job : text[l] = "bad"
  /\ text' = [l \in Lists |-> IF l \in job /\ (Cardinality(job) = 1 \/ DESIGN = "throwsAll") THEN "none" ELSE text[l]]
  /\ tries' = [l \in Lists |-> IF l \in job THEN (IF tries[l] < 2 THEN 2 ELSE MaxTries) ELSE tries[l]]
  /\ rested' = [l \in Lists |-> IF l \in job THEN 0 ELSE rested[l]]
  /\ job' = {}
  /\ cut' = [l \in Lists |-> IF l \in job THEN "no" ELSE cut[l]]
  /\ UNCHANGED <<aside, asked, last, phone, luck>>

\* You leave Maglev during the compile, and Android stops or closes it. That
\* says nothing about the lists, so it isn't counted: they wait an hour, or
\* what is left of a longer wait. With "big" in it this may happen every time,
\* as each of your visits may be shorter than that compile.
CutOff ==
  /\ job # {}
  /\ IF "big" \in job THEN UNCHANGED luck ELSE luck > 0 /\ luck' = luck - 1
  /\ job' = {}
  /\ cut' = [l \in Lists |-> IF l \in job THEN "hour" ELSE cut[l]]
  /\ \E closed \in BOOLEAN : asked' = IF closed THEN {} ELSE asked
  /\ UNCHANGED <<aside, text, tries, rested, last, phone>>

\* An hour after a cut-off. After two failures the count says enough, so the
\* cut-off needs no remembering (fewer states).
HourOver == [l \in Lists |-> IF cut[l] = "hour" THEN (IF tries[l] >= 2 THEN "no" ELSE "past") ELSE cut[l]]

Hour ==
  /\ cut' = HourOver
  /\ cut' # cut
  /\ UNCHANGED <<aside, text, tries, rested, asked, job, last, phone, luck>>

Day ==
  /\ \E l \in aside : rested[l] < MaxRest
  /\ rested' = [l \in Lists |-> IF l \in aside /\ rested[l] < MaxRest THEN rested[l] + 1 ELSE rested[l]]
  /\ cut' = HourOver
  /\ UNCHANGED <<aside, text, tries, asked, job, last, phone, luck>>

\* The battery and the link matter only as a compile starts.
PhoneBecomes(p) ==
  /\ job = {}
  /\ phone # p
  /\ phone' = p
  /\ UNCHANGED <<aside, text, tries, rested, asked, job, last, luck, cut>>

Next ==
  \/ \E s \in SUBSET Lists : Start(s)
  \/ UpdateNow \/ Live \/ Fails \/ Refused \/ CutOff \/ Hour \/ Day
  \/ \E p \in {"fine", "low", "metered"} : PhoneBecomes(p)

Spec == Init /\ [][Next]_vars

\* What happens on its own: every compile ends, time passes, the phone is
\* charged and on Wi-Fi now and then, and a list that may be compiled again and
\* again is compiled at some point.
Fairness ==
  /\ WF_vars(Live \/ Fails \/ Refused \/ CutOff)
  /\ WF_vars(Hour)
  /\ WF_vars(Day)
  /\ SF_vars(PhoneBecomes("fine"))
  /\ \A l \in Lists : SF_vars(\E s \in SUBSET Lists : l \in s /\ Start(s))

LiveSpec == Spec /\ Fairness

\* Rules.

\* A list that fits on this phone is in use again in the end, whatever else was
\* set aside with it, however short your visits are for a compile with a list
\* that doesn't fit, and with nobody tapping Update now.
FitsComesBack == <>("small" \notin aside)

\* A compile nobody asked for comes only after the wait for that many failures,
\* and that wait grows. Nor does one start in the hour after a cut-off.
WaitGrows == [][\A l \in job' \ job : l \in asked \/ (rested[l] >= LongerWait(tries[l]) /\ cut[l] # "hour")]_vars

\* A compile nobody asked for never runs on a low battery, nor downloads on a
\* link that costs money.
SparesPhone == [][\A l \in job' \ job : l \in asked \/ PhoneCan(l)]_vars

\* A good text of a list still set aside is never thrown away for another
\* list's fault, so it needs no second download.
GoodTextStays == [][\A l \in aside' : text[l] = "good" => text'[l] = "good"]_vars
=============================================================================
