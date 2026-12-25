------------------------ MODULE CallbackOrder ------------------------
EXTENDS Naturals, Sequences
\* The tab shows site X and opens a page of site P that answers 401. The first challenge is refused, because X still
\* runs. The site's 401 page must then replace X, and the same address must be loaded again and ask.
\* The page behind the sign-in may jump away by script before it was drawn. The sign-in must be saved all the same.
CONSTANTS
  AskAt,          \* the callback that may load again: "finish", "commit", or "both" (whichever of the two comes last)
  NavEndsAt,      \* the callback after which the tab no longer takes a challenge as its own: "commit" or "shown"
  IgnoresOldPage, \* TRUE: onPageCommitVisible is ignored while a load of the same address has not committed
  ShownNamesPage, \* TRUE: onPageCommitVisible also says which page runs
  SavesAt,        \* the callback that shows the site let the person in: "commit" (doUpdateVisitedHistory) or "shown".
                  \* onPageCommitVisible counts with both.
  NeedsStart,     \* TRUE: a commit counts only when onPageStarted came after the answer was sent
  JumpWaits       \* TRUE: a jump gives the save up behind the callbacks that are already posted, not at once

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
  prompted, saving, entered, saved,
  started,    \* onPageStarted came after the answer was sent
  jumped,     \* the page on screen went elsewhere by script
  touched     \* the page on screen changed its own history
more == <<started, jumped, touched>>
vars == <<empty, live, loads, net, nav, queue, unseen, refusal, finished, prompted, saving, entered, saved, more>>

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
        /\ started = FALSE
        /\ jumped = FALSE
        /\ touched = FALSE

\* With no body, onPageFinished is posted before the history callback. With a body it follows the load.
Refused == IF empty THEN <<"httpError", "start", "finished", "history">>
           ELSE <<"httpError", "start", "history", "finished">>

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
  /\ UNCHANGED <<empty, live, loads, nav, unseen, saving, entered, saved, more>>

HttpError ==
  /\ queue # <<>> /\ Head(queue) = "httpError"
  /\ queue' = Tail(queue)
  /\ refusal' = IF refusal = "waiting" THEN "answered" ELSE refusal
  /\ UNCHANGED <<empty, live, loads, net, nav, unseen, finished, prompted, saving, entered, saved, more>>

\* onPageStarted: posted when a page commits, before the history callback, and never for a change inside a page.
Start ==
  /\ queue # <<>> /\ Head(queue) = "start"
  /\ queue' = Tail(queue)
  /\ started' = (started \/ saving)
  /\ UNCHANGED <<empty, live, loads, net, nav, unseen, refusal, finished, prompted, saving, entered, saved, jumped, touched>>

AcceptsCommit == SavesAt = "commit" /\ saving /\ (started \/ ~NeedsStart)

\* doUpdateVisitedHistory: the page committed.
History ==
  /\ queue # <<>> /\ Head(queue) = "history"
  /\ LET ask == refusal = "answered" /\ (AskAt = "commit" \/ (AskAt = "both" /\ finished))
     IN /\ net' = IF ask THEN "asked" ELSE net
        /\ refusal' = IF ask THEN "none" ELSE refusal
  /\ queue' = Tail(queue)
  /\ live' = "P"
  /\ nav' = IF NavEndsAt = "commit" THEN FALSE ELSE nav
  \* A page that jumped is gone before it was drawn.
  /\ unseen' = IF jumped THEN unseen ELSE unseen \cup {loads}
  /\ saved' = (saved \/ AcceptsCommit)
  /\ saving' = (saving /\ ~AcceptsCommit)
  /\ UNCHANGED <<empty, loads, finished, prompted, entered, more>>

\* While the site checks the answer, its 401 page is still there and can call history.replaceState with its own address.
Touch == /\ net = "submitted" /\ unseen = {} /\ ~touched
         /\ touched' = TRUE
         /\ queue' = Append(queue, "sameDocument")
         /\ UNCHANGED <<empty, live, loads, net, nav, unseen, refusal, finished, prompted, saving, entered, saved, started, jumped>>
\* doUpdateVisitedHistory again. Nothing tells Maglev that no new page came.
SameDocument ==
  /\ queue # <<>> /\ Head(queue) = "sameDocument"
  /\ queue' = Tail(queue)
  /\ nav' = IF NavEndsAt = "commit" THEN FALSE ELSE nav
  /\ saved' = (saved \/ AcceptsCommit)
  /\ saving' = (saving /\ ~AcceptsCommit)
  /\ UNCHANGED <<empty, live, loads, net, unseen, refusal, finished, prompted, entered, more>>

\* onPageFinished. "finish" gives up when X is still the page that runs.
Finished ==
  /\ queue # <<>> /\ Head(queue) = "finished"
  /\ LET ask == refusal = "answered" /\ live = "P" /\ AskAt # "commit"
     IN /\ net' = IF ask THEN "asked" ELSE net
        /\ refusal' = IF ask \/ AskAt = "finish" THEN "none" ELSE refusal
  /\ queue' = Tail(queue)
  /\ nav' = FALSE
  /\ finished' = (refusal = "answered")
  /\ UNCHANGED <<empty, live, loads, unseen, prompted, saving, entered, saved, more>>

\* onPageCommitVisible waits for the page to be drawn, so it can come long after the callbacks above.
Shown ==
  /\ \E n \in unseen :
       LET accepts == n # 0 /\ saving /\ ~(IgnoresOldPage /\ nav)
       IN /\ unseen' = unseen \ {n}
          /\ live' = IF ShownNamesPage THEN (IF n = 0 THEN "X" ELSE "P") ELSE live
          /\ nav' = IF n # 0 /\ NavEndsAt = "shown" THEN FALSE ELSE nav
          /\ saved' = (saved \/ accepts)
          /\ saving' = (saving /\ ~accepts)
  /\ UNCHANGED <<empty, loads, net, queue, refusal, finished, prompted, entered, more>>

Load == /\ net = "asked"
        /\ net' = "loading"
        /\ loads' = loads + 1
        /\ nav' = TRUE
        /\ UNCHANGED <<empty, live, queue, unseen, refusal, finished, prompted, saving, entered, saved, more>>
\* shouldInterceptRequest, on another thread.
Request == /\ net = "loading"
           /\ net' = "requested"
           /\ nav' = TRUE
           /\ UNCHANGED <<empty, live, loads, queue, unseen, refusal, finished, prompted, saving, entered, saved, more>>
Submit == /\ net = "prompt"
          /\ net' = "submitted"
          /\ saving' = TRUE
          /\ UNCHANGED <<empty, live, loads, nav, queue, unseen, refusal, finished, prompted, entered, saved, more>>
Enter == /\ net = "submitted"
         /\ net' = "idle"
         /\ entered' = TRUE
         /\ queue' = queue \o <<"start", "history", "finished">>
         /\ UNCHANGED <<empty, live, loads, nav, unseen, refusal, finished, prompted, saving, saved, more>>

\* shouldOverrideUrlLoading for a jump by script. WebView calls it at once, so it can overtake the callbacks in the queue.
\* Before the site let the person in it is the old page that jumps, and that ends the load.
Jump == /\ net = "submitted" \/ entered
        /\ ~jumped
        /\ jumped' = TRUE
        /\ net' = "idle"
        /\ unseen' = unseen \ {loads}
        /\ queue' = IF JumpWaits THEN Append(queue, "giveUp") ELSE queue
        /\ saving' = (saving /\ JumpWaits)
        /\ UNCHANGED <<empty, live, loads, nav, refusal, finished, prompted, entered, saved, started, touched>>
GiveUp ==
  /\ queue # <<>> /\ Head(queue) = "giveUp"
  /\ queue' = Tail(queue)
  /\ saving' = FALSE
  /\ UNCHANGED <<empty, live, loads, net, nav, unseen, refusal, finished, prompted, entered, saved, more>>

Quiet == net = "idle" /\ queue = <<>> /\ unseen = {}
Rest == Quiet /\ UNCHANGED vars
Next == Challenge \/ HttpError \/ Start \/ History \/ Touch \/ SameDocument \/ Finished \/ Shown \/ Load \/ Request
        \/ Submit \/ Enter \/ Jump \/ GiveUp \/ Rest
Spec == Init /\ [][Next]_vars

\* When nothing more can happen, the person was asked.
AskedAgain == Quiet => prompted
OnlyOnce == loads <= 2
\* Never asked, and nothing filled in, while the other site can still run.
Owned == net \in {"prompt", "submitted"} => live = "P"
SavedAfterEntry == saved => entered
SaveLands == (Quiet /\ entered) => saved
=====================================================================
