---------------------------- MODULE EarlyRequest ----------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES now, asked, judged, began, heard, started, held, rows, bound
vars == <<now, asked, judged, began, heard, started, held, rows, bound>>
\* One media request of the old page and one of the new. 0: it has not happened.
\* The document begins, its script's word is heard and WebView's page start is told
\* at three moments; the last two come in either order, and filtering can outlast both.
Pages == {"old", "new"}
Init == /\ now = 0 /\ asked = [p \in Pages |-> 0] /\ judged = {}
        /\ began = 0 /\ heard = 0 /\ started = 0
        /\ held = {} /\ rows = {} /\ bound = FALSE
\* The waiting requests that the started page gets. h: when its word was heard.
Own(S, h) == CASE Design = "drop" -> {}
               [] Design = "all" -> S
               [] Design = "arrival" -> {p \in S : asked[p] >= h}
               [] OTHER -> {p \in S : asked[p] >= began}
Begin == /\ began = 0 /\ now' = now + 1 /\ began' = now'
         /\ UNCHANGED <<asked, judged, heard, started, held, rows, bound>>
Ask(p) == /\ asked[p] = 0
          /\ IF p = "old" THEN began = 0 ELSE began > 0
          /\ now' = now + 1 /\ asked' = [asked EXCEPT ![p] = now']
          /\ UNCHANGED <<judged, began, heard, started, held, rows, bound>>
Filter(p) ==
  /\ asked[p] > 0 /\ p \notin judged /\ judged' = judged \cup {p}
  /\ IF started > 0 /\ asked[p] > started
       THEN rows' = rows \cup {p} /\ UNCHANGED held
       ELSE IF started > 0 /\ heard > 0
         THEN rows' = rows \cup Own({p}, heard) /\ UNCHANGED held
         ELSE /\ held' = held \cup {p}
              /\ rows' = IF started = 0 THEN rows \cup {p} ELSE rows
  /\ UNCHANGED <<now, asked, began, heard, started, bound>>
Start == /\ began > 0 /\ started = 0 /\ now' = now + 1 /\ started' = now'
         /\ rows' = IF heard > 0 THEN Own(held, heard) ELSE {}
         /\ held' = IF heard > 0 THEN {} ELSE held
         /\ bound' = (bound /\ Design # "forget")
         /\ UNCHANGED <<asked, judged, began, heard>>
Hear == /\ began > 0 /\ heard = 0 /\ now' = now + 1 /\ heard' = now'
        /\ rows' = IF started > 0 THEN rows \cup Own(held, now') ELSE rows
        /\ held' = IF started > 0 THEN {} ELSE held
        /\ bound' = TRUE
        /\ UNCHANGED <<asked, judged, began, started>>
Done == /\ started > 0 /\ heard > 0 /\ "new" \in judged
        /\ (asked["old"] = 0 \/ "old" \in judged)
Step == Begin \/ Start \/ Hear \/ \E p \in Pages : Ask(p) \/ Filter(p)
Next == Step \/ (Done /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Step)
\* The new page's list never shows what the old page asked for.
Isolated == started > 0 => "old" \notin rows
\* Whatever the order, the new page's own request ends up in its list.
Complete == Done => "new" \in rows
\* Once both are told, the document's frame is still registered.
Listening == started > 0 /\ heard > 0 => bound
Settles == <>Done
=============================================================================
