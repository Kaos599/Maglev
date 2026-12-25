---- MODULE SiteCookies ----
\* "Allow cookies from other sites" for one site. WebView has one switch per tab, not one per page, so Maglev has to move
\* that switch as the tab goes from a site on the list to one that isn't and back. WebView tells Maglev about a new page
\* a moment after the page is there, so moving the switch only then is too late for the page's first requests.
EXTENDS FiniteSets
CONSTANTS Sites, DESIGN
None == "none"

VARIABLES
    list,    \* the sites with the switch on
    page,    \* the site whose page is really in the tab
    nav,     \* where a navigation WebView is working on goes, or None
    seen,    \* Maglev was told about that navigation before it began
    told,    \* the page start of `page` has reached Maglev
    newer,   \* Maglev began another navigation after `page` came and before it heard of it
    report,  \* word that the navigation in `going` ended with no page is on its way
    shown,   \* the site Maglev believes is in the tab
    going,   \* the site Maglev believes the tab is on its way to, or None
    spent,   \* the time the tab may be open early over the site shown is used up
    last     \* how the last page came in: its site, and the tab's switch at that moment
vars == <<list, page, nav, seen, told, newer, report, shown, going, spent, last>>

Any == Sites \cup {None}

\* The tab's switch: TRUE lets cookies from other sites through.
Open ==
    IF DESIGN = "atPageStart" \/ going = None THEN shown \in list
    ELSE /\ going \in list
         /\ \/ shown \in list \/ shown = None \/ ~spent \/ DESIGN = "noLimit"

Init ==
    /\ list = {} /\ page = None /\ nav = None /\ seen = FALSE /\ told = TRUE /\ newer = FALSE /\ report = FALSE
    /\ shown = None /\ going = None /\ spent = FALSE
    /\ last = [site |-> None, seen |-> FALSE, open |-> FALSE, allowed |-> FALSE, spent |-> FALSE]

\* The switch in the page menu or in Site settings. The reload that follows is a Begin.
YouSwitch(s) ==
    /\ list' = IF s \in list THEN list \ {s} ELSE list \cup {s}
    /\ UNCHANGED <<page, nav, seen, told, newer, report, shown, going, spent, last>>

\* A typed address, a link, a redirect hop, Back, Forward or Reload: Maglev approves it before WebView starts it.
Begin(s) ==
    /\ nav' = s /\ seen' = TRUE /\ going' = s /\ report' = FALSE
    /\ newer' = (newer \/ ~told)
    /\ UNCHANGED <<list, page, told, shown, spent, last>>

\* A form post or the page's own history.back(): WebView asks nobody.
PageMoves(s) ==
    /\ page # None
    /\ nav' = s /\ seen' = FALSE
    /\ report' = (report \/ (nav # None /\ seen))
    /\ UNCHANGED <<list, page, told, newer, shown, going, spent, last>>

\* WebView puts the new page in the tab. Its first requests go out now.
PageComes ==
    /\ nav # None
    /\ page' = nav /\ nav' = None /\ told' = FALSE /\ newer' = FALSE
    /\ last' = [site |-> nav, seen |-> seen, open |-> Open, allowed |-> nav \in list, spent |-> spent]
    /\ UNCHANGED <<list, seen, report, shown, going, spent>>

\* The page start reaches Maglev. One that is late leaves the navigation begun since alone.
PageStart ==
    /\ ~told
    /\ told' = TRUE /\ newer' = FALSE
    /\ IF newer /\ DESIGN = "ignoresLateStart" THEN UNCHANGED <<shown, going, report, spent>>
       ELSE /\ shown' = page /\ spent' = (spent /\ shown = page)
            /\ going' = IF newer THEN going ELSE None
            /\ report' = IF newer THEN report ELSE FALSE
    /\ UNCHANGED <<list, page, nav, seen, last>>

\* It turned into a download, failed, or had no content: the page that was there stays.
NoPage ==
    /\ nav # None
    /\ nav' = None /\ report' = (report \/ seen)
    /\ UNCHANGED <<list, page, seen, told, newer, shown, going, spent, last>>

NoPageReport ==
    /\ report
    /\ report' = FALSE /\ going' = (IF DESIGN = "neverEnds" THEN going ELSE None) /\ shown' = page
    /\ UNCHANGED <<list, page, nav, seen, told, newer, spent, last>>

YouStop ==
    /\ nav # None
    /\ nav' = None /\ report' = FALSE /\ going' = None /\ shown' = page
    /\ UNCHANGED <<list, page, seen, told, newer, spent, last>>

\* Ten seconds after the tab was first opened early over a blocked page.
TimeUp ==
    /\ ~spent /\ shown # None /\ shown \notin list
    /\ spent' = TRUE
    /\ UNCHANGED <<list, page, nav, seen, told, newer, report, shown, going, last>>

Next ==
    \/ \E s \in Sites : YouSwitch(s) \/ Begin(s) \/ PageMoves(s)
    \/ PageComes \/ PageStart \/ NoPage \/ NoPageReport \/ YouStop \/ TimeUp

Spec == Init /\ [][Next]_vars /\ WF_vars(PageStart) /\ WF_vars(NoPageReport) /\ WF_vars(TimeUp)

TypeOK ==
    /\ list \subseteq Sites /\ {page, nav, shown, going} \subseteq Any
    /\ {seen, told, newer, report, spent} \subseteq BOOLEAN
    /\ last \in [site : Any, seen : BOOLEAN, open : BOOLEAN, allowed : BOOLEAN, spent : BOOLEAN]

SettledPageKeepsItsRule == (told /\ nav = None /\ ~report) => (Open <=> page \in list)
BlockedPageStartsBlocked == (last.seen /\ ~last.allowed) => ~last.open
AllowedPageStartsAllowed == (last.seen /\ last.allowed /\ ~last.spent) => last.open
OpenOverBlocked == Open /\ page # None /\ page \notin list
LeavingEnds == OpenOverBlocked ~> ~OpenOverBlocked
====
