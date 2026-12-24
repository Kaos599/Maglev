---- MODULE HistoryMode ----
EXTENDS Naturals, Sequences
CONSTANTS Design, Limit
VARIABLES entries, index, target, mode, origin, started, phase, gen,
          post, sent, issued, fit, fitLive, viewZoom, lastHistory, lastReload, bad
vars == <<entries, index, target, mode, origin, started, phase, gen,
          post, sent, issued, fit, fitLive, viewZoom, lastHistory, lastReload, bad>>

Entry(url, method, desktop) == [url |-> url, method |-> method, mode |-> desktop, zoom |-> FALSE]
Empty == [g |-> 0, i |-> 1]
Post(g, i) == [g |-> g, i |-> i]
Init == /\ entries = <<Entry("A", "GET", FALSE)>>
        /\ index = 1 /\ target = 1 /\ mode = FALSE /\ origin = FALSE
        /\ started = FALSE /\ phase = "seed" /\ gen = 0
        /\ post = Empty /\ sent = FALSE /\ issued = 0 /\ bad = FALSE
        /\ fit = Empty /\ fitLive = FALSE /\ viewZoom = FALSE
        /\ lastHistory = 0 /\ lastReload = 0

\* Establish A -> B -> C on mobile, then reload C in desktop mode.
SeedNext == /\ phase = "seed" /\ Len(entries) < 3
            /\ entries' = Append(entries, Entry(IF Len(entries) = 1 THEN "B" ELSE "C",
                                              IF Len(entries) = 1 THEN "POST" ELSE "GET", FALSE))
            /\ index' = Len(entries) + 1 /\ target' = index'
            /\ UNCHANGED <<mode, origin, started, phase, gen, post, sent, issued, bad, fit, fitLive, viewZoom, lastHistory, lastReload>>
SeedDesktop == /\ phase = "seed" /\ Len(entries) = 3
               /\ entries' = [entries EXCEPT ![index].mode = TRUE]
               /\ mode' = TRUE /\ phase' = "idle"
               /\ UNCHANGED <<index, target, origin, started, gen, post, sent, issued, bad, fit, fitLive, viewZoom, lastHistory, lastReload>>

\* Entry indices may be reused after a new navigation truncates forward history.
\* A generation identifies the gesture, even for repeated URLs or reused indices.
Traverse(i) == /\ phase \in {"idle", "queued"} /\ gen < Limit
               /\ i \in 1..Len(entries) /\ i # index
               /\ gen' = gen + 1 /\ target' = i /\ origin' = entries[index].mode
               /\ started' = FALSE /\ phase' = "travelling"
               /\ fitLive' = FALSE
               /\ UNCHANGED <<entries, index, mode, post, sent, issued, bad, fit, viewZoom, lastHistory, lastReload>>
Started == /\ phase = "travelling" /\ ~started
           /\ started' = TRUE
           \* A page start can accompany a cached history entry.
           /\ UNCHANGED <<entries, index, target, mode, origin, phase, gen, post, sent, issued, bad, fit, fitLive, viewZoom, lastHistory, lastReload>>

\* Only a finished callback accepted for the current generation and target
\* decides whether to reload. A POST must never be replayed.
Need(i) == entries[i].method = "GET" /\ entries[i].mode # mode
Decision == entries[target].method = "GET" /\
            (IF Design = "outgoing" THEN (IF started THEN mode ELSE origin) ELSE entries[target].mode) # mode
NeedsFit(i) == entries[i].method # "GET" /\ mode /\ ~entries[i].mode
VisualOnly(i) == NeedsFit(i) /\ ~entries[i].zoom
Finished == /\ phase = "travelling"
            /\ index' = target /\ viewZoom' = entries[target].zoom /\ lastHistory' = gen
            /\ post' = IF Decision THEN Post(gen, target) ELSE post
            /\ phase' = IF Decision THEN "queued" ELSE "idle"
            /\ fitLive' = (NeedsFit(target) /\ Design # "noVisualFit"
                        /\ (~entries[target].zoom \/ Design = "eraseSavedZoom"))
            /\ fit' = IF fitLive' THEN Post(gen, target) ELSE fit
            /\ entries' = IF entries[target].method # "GET"
                          THEN [entries EXCEPT ![target].mode = mode] ELSE entries
            /\ bad' = (bad \/ (Decision # Need(target)) \/ (fitLive' # VisualOnly(target)))
            /\ UNCHANGED <<target, mode, origin, started, gen, sent, issued, lastReload>>

\* A posted action is rechecked on the UI thread. Keep invalidated posts
\* in the abstraction until discarded so stale runnable delivery is explored.
Valid == /\ post.g # 0 /\ phase = "queued" /\ post.g = gen
         /\ post.i = index /\ entries[index].method = "GET"
         /\ entries[index].mode # mode /\ issued # gen
Dispatch == /\ post.g # 0 /\ (Valid \/ Design = "stale")
            /\ bad' = (bad \/ ~Valid)
            /\ sent' = mode /\ issued' = gen /\ post' = Empty
            /\ phase' = "reloading"
            /\ UNCHANGED <<entries, index, target, mode, origin, started, gen, fit, fitLive, viewZoom, lastHistory, lastReload>>
Discard == /\ post.g # 0 /\ ~Valid
           /\ post' = Empty /\ phase' = IF phase = "queued" THEN "idle" ELSE phase
           /\ UNCHANGED <<entries, index, target, mode, origin, started, gen, sent, issued, bad, fit, fitLive, viewZoom, lastHistory, lastReload>>
\* Old and outgoing callbacks may arrive after another navigation. Only the
\* matching generation and target may run Finished.
FinishEvent(g, i) == IF phase = "travelling" /\ g = gen /\ i = target /\ lastHistory # g
                     THEN Finished ELSE UNCHANGED vars

ReloadFinished == /\ phase = "reloading"
                  /\ entries' = [entries EXCEPT ![index].mode = sent, ![index].zoom = FALSE]
                  /\ phase' = "idle" /\ viewZoom' = FALSE /\ lastReload' = gen
                  \* Only a fresh mode-changing reload may schedule a fit.
                  /\ fit' = IF sent THEN Post(gen, index) ELSE fit
                  /\ fitLive' = sent
                  /\ bad' = (bad \/ entries[index].mode = sent \/ entries[index].method # "GET")
                  /\ UNCHANGED <<index, target, mode, origin, started, gen, post, sent, issued, lastHistory>>

\* A duplicate or late reload callback cannot finish a different reload.
ReloadEvent(g, i) == IF phase = "reloading" /\ g = gen /\ i = index /\ lastReload # g
                     THEN ReloadFinished ELSE UNCHANGED vars

\* New navigation, Stop and replacement invalidate a queued generation.
\* A new navigation is a fresh request, including a possible POST.
Navigate(url, method) == /\ phase \in {"idle", "queued", "travelling", "reloading"}
                         /\ gen < Limit /\ index < 4
                         /\ entries' = Append(SubSeq(entries, 1, index), Entry(url, method, mode))
                         /\ index' = index + 1 /\ target' = index'
                         /\ gen' = gen + 1 /\ phase' = "idle" /\ fitLive' = FALSE /\ viewZoom' = FALSE
                         /\ UNCHANGED <<mode, origin, started, post, sent, issued, bad, fit, lastHistory, lastReload>>
Cancel == /\ phase \in {"travelling", "queued", "reloading"} /\ gen < Limit
          /\ gen' = gen + 1 /\ phase' = "idle" /\ target' = index
          /\ fitLive' = FALSE /\ viewZoom' = entries[index].zoom
          /\ UNCHANGED <<entries, index, mode, origin, started, post, sent, issued, bad, fit, lastHistory, lastReload>>
\* A preference change while a traversal or its posted action is pending.
Toggle == /\ phase \in {"travelling", "queued"} /\ mode' = ~mode
          /\ UNCHANGED <<entries, index, target, origin, started, phase, gen, post, sent, issued, bad, fit, fitLive, viewZoom, lastHistory, lastReload>>
\* A settled cached response changes viewport in place without a request.
SettledToggle == /\ phase = "idle" /\ entries[index].method # "GET"
                 /\ mode' = ~mode /\ fitLive' = FALSE
                 /\ entries' = IF Design = "staleSettledMode" THEN entries
                               ELSE [entries EXCEPT ![index].mode = mode']
                 /\ bad' = (bad \/ entries'[index].mode # mode')
                 /\ UNCHANGED <<index, target, origin, started, phase, gen, post,
                                 sent, issued, fit, viewZoom, lastHistory, lastReload>>
Pinch == /\ phase = "idle" /\ ~entries[index].zoom
         /\ entries' = [entries EXCEPT ![index].zoom = TRUE] /\ viewZoom' = TRUE /\ fitLive' = FALSE
         /\ UNCHANGED <<index, target, mode, origin, started, phase, gen, post, sent, issued, bad, fit, lastHistory, lastReload>>

\* A manual reload, replacement, navigation or touch invalidates the fit
\* even if its runnable has already been posted. Keep the token until delivery.
ManualReload == /\ phase \in {"idle", "queued", "travelling", "reloading"} /\ gen < Limit
                /\ gen' = gen + 1 /\ phase' = "idle" /\ target' = index
                /\ fitLive' = FALSE /\ viewZoom' = entries[index].zoom
                /\ UNCHANGED <<entries, index, mode, origin, started, post, sent, issued,
                                fit, lastHistory, lastReload, bad>>
Replace(url, method) == /\ phase \in {"idle", "queued", "travelling", "reloading"} /\ gen < Limit
                        /\ entries' = [entries EXCEPT ![index] = Entry(url, method, mode)]
                        /\ gen' = gen + 1 /\ target' = index /\ phase' = "idle"
                        /\ fitLive' = FALSE /\ viewZoom' = FALSE
                        /\ UNCHANGED <<index, mode, origin, started, post, sent, issued,
                                        fit, lastHistory, lastReload, bad>>
Touch == /\ phase = "idle" /\ fitLive
         /\ fitLive' = FALSE
         /\ UNCHANGED <<entries, index, target, mode, origin, started, phase, gen,
                         post, sent, issued, fit, viewZoom, lastHistory, lastReload, bad>>
FitValid == /\ fit.g # 0 /\ fitLive /\ fit.g = gen /\ fit.i = index
            /\ phase = "idle" /\ mode /\ entries[index].mode /\ ~entries[index].zoom
ApplyFit == /\ FitValid
            /\ fit' = Empty /\ fitLive' = FALSE
            /\ UNCHANGED <<entries, viewZoom, index, target, mode, origin, started, phase, gen,
                            post, sent, issued, lastHistory, lastReload, bad>>
DiscardFit == /\ fit.g # 0 /\ ~FitValid
              /\ fit' = Empty /\ fitLive' = FALSE
              /\ UNCHANGED <<entries, index, target, mode, origin, started, phase, gen,
                              post, sent, issued, viewZoom, lastHistory, lastReload, bad>>

Next == SeedNext \/ SeedDesktop \/ (\E i \in 1..Len(entries) : Traverse(i))
        \/ Started \/ (\E g \in 0..Limit : \E i \in 1..Len(entries) : FinishEvent(g, i))
        \/ Dispatch \/ Discard
        \/ (\E g \in 0..Limit : \E i \in 1..Len(entries) : ReloadEvent(g, i))
        \/ (\E u \in {"A", "B", "C"} : \E m \in {"GET", "POST"} : Navigate(u, m))
        \/ (\E u \in {"A", "B", "C"} : \E m \in {"GET", "POST"} : Replace(u, m))
        \/ ManualReload \/ Touch \/ ApplyFit \/ DiscardFit
        \/ Cancel \/ Toggle \/ SettledToggle \/ Pinch \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Dispatch \/ Discard) /\ WF_vars(\E g \in 0..Limit : \E i \in 1..Len(entries) : ReloadEvent(g, i)) /\ WF_vars(ApplyFit \/ DiscardFit)
NoBad == ~bad
ZoomMatches == phase \in {"idle", "queued"} => viewZoom = entries[index].zoom
FinishOnce == (phase = "travelling" => lastHistory # gen) /\
              (phase = "reloading" => lastReload # gen)
ReloadEligible == phase = "reloading" => entries[index].method = "GET"
FitOwned == fitLive => /\ fit.g = gen /\ fit.i = index /\ phase = "idle"
                      /\ mode /\ entries[index].mode /\ ~entries[index].zoom
                      /\ IF entries[index].method = "GET" THEN lastReload = fit.g /\ sent
                         ELSE lastHistory = fit.g /\ issued # fit.g
QueuedSettles == (phase = "queued") ~> (phase # "queued")
====
