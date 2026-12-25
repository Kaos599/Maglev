------------------------ MODULE CallbackOrder ------------------------
EXTENDS Naturals, Sequences
\* The tab shows site X and opens a page of site P that answers 401. The first challenge is refused, because X still
\* runs. The site's 401 page must then replace X, and the same address must be loaded again and ask.
CONSTANTS
  AskAt,          \* the callback that may load again: "finish", "commit", or "both" (whichever of the two comes last)
  NavEndsAt,      \* the callback after which the tab no longer takes a challenge as its own: "commit" or "shown"
  IgnoresOldPage, \* TRUE: onPageCommitVisible is ignored while a load of the same address has not committed
  ShownNamesPage  \* TRUE: onPageCommitVisible also says which page runs

VARIABLES
  empty,      \* the 401 has no body, so WebView commits an error page of its own
  live,       \* the page whose scripts can run: "X" or "P"
  loads,      \* how often P was loaded
  net,        \* "asked": loading again is posted. "loading": loadUrl was called. "requested": the request went out.
              \* then "prompt", "submitted" or "idle"
  nav,        \* a page is loading, so a challenge can be its own
  queue,      \* callbacks WebView posted and the main thread has not run yet, in order
  unseen,     \* loads whose onPageCommitVisible is still to come, 0 for X. It is not in the queue.
  refusal,    \* "none", "waiting" for the 401, or "answered" by it
  finished,   \* onPageFinished came for the refused load
  prompted, saving, entered, saved
vars == <<empty, live, loads, net, nav, queue, unseen, refusal, finished, prompted, saving, entered, saved>>

Init == /\ empty \in BOOLEAN
        /\ live = "X"
        /\ loads = 1
        /\ net = "requested"
        /\ nav = TRUE
        /\ queue = <<>>
        /\ unseen = {0}
        /\ refusal = "none"
        /\ finished = FALSE
        /\ prompted = FALSE
        /\ saving = FALSE
        /\ entered = FALSE
        /\ saved = FALSE

\* With no body, onPageFinished is posted before the history callback. With a body it follows the load.
Refused == IF empty THEN <<"httpError", "finished", "history">> ELSE <<"httpError", "history", "finished">>

Challenge ==
  /\ net = "requested"
  /\ IF nav /\ live = "P"
     THEN /\ net' = "prompt"
          /\ prompted' = TRUE
          /\ UNCHANGED <<queue, refusal, finished>>
     ELSE /\ net' = "idle"
          /\ queue' = queue \o Refused
          /\ refusal' = IF nav THEN "waiting" ELSE refusal
          /\ finished' = FALSE
          /\ UNCHANGED prompted
  /\ UNCHANGED <<empty, live, loads, nav, unseen, saving, entered, saved>>

HttpError ==
  /\ queue # <<>> /\ Head(queue) = "httpError"
  /\ queue' = Tail(queue)
  /\ refusal' = IF refusal = "waiting" THEN "answered" ELSE refusal
  /\ UNCHANGED <<empty, live, loads, net, nav, unseen, finished, prompted, saving, entered, saved>>

\* doUpdateVisitedHistory: the page committed.
History ==
  /\ queue # <<>> /\ Head(queue) = "history"
  /\ LET ask == refusal = "answered" /\ (AskAt = "commit" \/ (AskAt = "both" /\ finished))
     IN /\ net' = IF ask THEN "asked" ELSE net
        /\ refusal' = IF ask THEN "none" ELSE refusal
  /\ queue' = Tail(queue)
  /\ live' = "P"
  /\ nav' = IF NavEndsAt = "commit" THEN FALSE ELSE nav
  /\ unseen' = unseen \cup {loads}
  /\ UNCHANGED <<empty, loads, finished, prompted, saving, entered, saved>>

\* onPageFinished. "finish" gives up when X is still the page that runs.
Finished ==
  /\ queue # <<>> /\ Head(queue) = "finished"
  /\ LET ask == refusal = "answered" /\ live = "P" /\ AskAt # "commit"
     IN /\ net' = IF ask THEN "asked" ELSE net
        /\ refusal' = IF ask \/ AskAt = "finish" THEN "none" ELSE refusal
  /\ queue' = Tail(queue)
  /\ nav' = FALSE
  /\ finished' = (refusal = "answered")
  /\ UNCHANGED <<empty, live, loads, unseen, prompted, saving, entered, saved>>

\* onPageCommitVisible waits for the page to be drawn, so it can come long after the callbacks above.
Shown ==
  /\ \E n \in unseen :
       LET accepts == n # 0 /\ saving /\ ~(IgnoresOldPage /\ nav)
       IN /\ unseen' = unseen \ {n}
          /\ live' = IF ShownNamesPage THEN (IF n = 0 THEN "X" ELSE "P") ELSE live
          /\ nav' = IF n # 0 /\ NavEndsAt = "shown" THEN FALSE ELSE nav
          /\ saved' = (saved \/ accepts)
          /\ saving' = (saving /\ ~accepts)
  /\ UNCHANGED <<empty, loads, net, queue, refusal, finished, prompted, entered>>

Load == /\ net = "asked"
        /\ net' = "loading"
        /\ loads' = loads + 1
        /\ nav' = TRUE
        /\ UNCHANGED <<empty, live, queue, unseen, refusal, finished, prompted, saving, entered, saved>>
\* shouldInterceptRequest, on another thread.
Request == /\ net = "loading"
           /\ net' = "requested"
           /\ nav' = TRUE
           /\ UNCHANGED <<empty, live, loads, queue, unseen, refusal, finished, prompted, saving, entered, saved>>
Submit == /\ net = "prompt"
          /\ net' = "submitted"
          /\ saving' = TRUE
          /\ UNCHANGED <<empty, live, loads, nav, queue, unseen, refusal, finished, prompted, entered, saved>>
Enter == /\ net = "submitted"
         /\ net' = "idle"
         /\ entered' = TRUE
         /\ queue' = queue \o <<"history", "finished">>
         /\ UNCHANGED <<empty, live, loads, nav, unseen, refusal, finished, prompted, saving, saved>>

Quiet == net = "idle" /\ queue = <<>> /\ unseen = {}
Rest == Quiet /\ UNCHANGED vars
Next == Challenge \/ HttpError \/ History \/ Finished \/ Shown \/ Load \/ Request \/ Submit \/ Enter \/ Rest
Spec == Init /\ [][Next]_vars

\* When nothing more can happen, the person was asked.
AskedAgain == Quiet => prompted
OnlyOnce == loads <= 2
\* Never asked, and nothing filled in, while the other site can still run.
Owned == net \in {"prompt", "submitted"} => live = "P"
SavedAfterEntry == saved => entered
SaveLands == (Quiet /\ entered) => saved
=====================================================================
