---------------------------- MODULE EarlyRequest ----------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES now, asked, judged, left, told, began, heard, mark, started, held, rows, bound
vars == <<now, asked, judged, left, told, began, heard, mark, started, held, rows, bound>>
\* One media request of each page. 0: it has not happened. The person left the "left"
\* page for the new one while it was on its way, and its document (left) can still come
\* first; its start is never told. The new document begins (began), its script's word is
\* heard and WebView's page start is told at three moments; the last two come in either
\* order, and filtering can outlast both. mark: since when a request counts as its own.
Pages == {"old", "left", "new"}
Init == /\ now = 0 /\ asked = [p \in Pages |-> 0] /\ judged = {}
        /\ left = 0 /\ told = FALSE /\ began = 0 /\ heard = FALSE
        /\ mark = 0 /\ started = 0 /\ held = {} /\ rows = {} /\ bound = FALSE
\* The waiting requests that the started page gets.
Own(S, m) == CASE Design = "drop" -> {}
               [] Design = "all" -> S
               [] OTHER -> {p \in S : asked[p] >= m}
BeginLeft == /\ left = 0 /\ began = 0 /\ now' = now + 1 /\ left' = now'
             /\ UNCHANGED <<asked, judged, told, began, heard, mark, started, held, rows, bound>>
Begin == /\ began = 0 /\ now' = now + 1 /\ began' = now'
         /\ UNCHANGED <<asked, judged, left, told, heard, mark, started, held, rows, bound>>
Ask(p) == /\ asked[p] = 0
          /\ CASE p = "old" -> left = 0 /\ began = 0
               [] p = "left" -> left > 0 /\ began = 0
               [] OTHER -> began > 0
          /\ now' = now + 1 /\ asked' = [asked EXCEPT ![p] = now']
          /\ UNCHANGED <<judged, left, told, began, heard, mark, started, held, rows, bound>>
Filter(p) ==
  /\ asked[p] > 0 /\ p \notin judged /\ judged' = judged \cup {p}
  /\ IF started > 0 /\ asked[p] > started
       THEN rows' = rows \cup {p} /\ UNCHANGED held
       ELSE IF started > 0 /\ mark > 0
         THEN rows' = rows \cup Own({p}, mark) /\ UNCHANGED held
         ELSE /\ held' = held \cup {p}
              /\ rows' = IF started = 0 THEN rows \cup {p} ELSE rows
  /\ UNCHANGED <<now, asked, left, told, began, heard, mark, started, bound>>
Start == /\ began > 0 /\ started = 0 /\ now' = now + 1 /\ started' = now'
         /\ rows' = IF mark > 0 THEN Own(held, mark) ELSE {}
         /\ held' = IF mark > 0 THEN {} ELSE held
         /\ bound' = (bound /\ Design # "forget")
         /\ UNCHANGED <<asked, judged, left, told, began, heard, mark>>
\* The app takes the word of a document that began at b. After the start the first one stands.
Word(b) == IF started > 0 /\ mark > 0
             THEN UNCHANGED <<mark, held, rows>>
             ELSE /\ mark' = IF Design = "arrival" THEN now' ELSE b
                  /\ rows' = IF started > 0 THEN rows \cup Own(held, mark') ELSE rows
                  /\ held' = IF started > 0 THEN {} ELSE held
Hear == /\ began > 0 /\ ~heard /\ now' = now + 1 /\ heard' = TRUE /\ bound' = TRUE
        /\ Word(began)
        /\ UNCHANGED <<asked, judged, left, told, began, started>>
\* It names its address, so the app knows that this is the page that was given up.
HearLeft == /\ left > 0 /\ ~told /\ now' = now + 1 /\ told' = TRUE
            /\ IF Design = "nameless" THEN Word(left) ELSE UNCHANGED <<mark, held, rows>>
            /\ UNCHANGED <<asked, judged, left, began, heard, started, bound>>
Done == /\ started > 0 /\ heard /\ "new" \in judged
        /\ \A p \in Pages : asked[p] = 0 \/ p \in judged
Step == BeginLeft \/ Begin \/ Start \/ Hear \/ HearLeft \/ \E p \in Pages : Ask(p) \/ Filter(p)
Next == Step \/ (Done /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(Step)
\* The new page's list never shows what another page asked for.
Isolated == started > 0 => rows \cap {"old", "left"} = {}
\* Whatever the order, the new page's own request ends up in its list.
Complete == Done => "new" \in rows
\* Once both are told, the document's frame is still registered.
Listening == started > 0 /\ heard => bound
Settles == <>Done
=============================================================================
