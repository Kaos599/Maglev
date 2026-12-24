------------------------ MODULE ManifestEvidence ------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Design
VARIABLES gen, blob, status, spent, retired, shown, explicit
vars == <<gen, blob, status, spent, retired, shown, explicit>>

\* One frame, two successive owners, zero for a detached frame.
IDs == {"a", "b", "c"}
Budget == 2
Slots == 1
Empty == [u \in IDs |-> "absent"]
Waiting == {u \in IDs : status[u] = "queued"}
Running == {u \in IDs : status[u] = "reading"}
Positive == {"HLS", "DASH"}
Bodies == Positive \cup {"CSS", "HTML", "unknown", "failure"}

Init == /\ gen = 1 /\ blob = FALSE /\ status = Empty /\ spent = 0
        /\ retired = {} /\ shown = {} /\ explicit = FALSE

\* Existing explicit playlist MIME reports immediately, independent of the fallback.
KnownMime == /\ gen # 0 /\ ~explicit /\ explicit' = TRUE
             /\ UNCHANGED <<gen, blob, status, spent, retired, shown>>

\* Eligible non-explicit XHR/fetch URLs only. Reserve at observation, even before play.
Observe(g, u) ==
    /\ g = gen /\ gen # 0 /\ status[u] = "absent"
    /\ (spent < Budget \/ Design = "unbounded")
    /\ spent' = spent + 1 /\ status' = [status EXCEPT ![u] = "queued"]
    /\ UNCHANGED <<gen, blob, retired, shown, explicit>>

VideoBlob(g) ==
    /\ g = gen /\ gen # 0 /\ ~blob /\ blob' = TRUE
    /\ UNCHANGED <<gen, status, spent, retired, shown, explicit>>

Start(u) ==
    /\ gen # 0 /\ blob /\ u \in Waiting /\ Cardinality(Running) < Slots
    /\ status' = [status EXCEPT ![u] = "reading"]
    /\ UNCHANGED <<gen, blob, spent, retired, shown, explicit>>

\* Classes describe actual bounded body evidence, independent of the claimed type.
Answer(u, b) ==
    /\ u \in Running
    /\ status' = [status EXCEPT ![u] = b]
    /\ shown' = IF b \in Positive \/ (Design = "guess" /\ b # "failure")
                THEN shown \cup {<<gen,u>>} ELSE shown
    /\ UNCHANGED <<gen, blob, spent, retired, explicit>>

Timeout(u) ==
    /\ u \in Running /\ status' = [status EXCEPT ![u] = "timeout"]
    /\ retired' = retired \cup {<<gen,u>>}
    /\ UNCHANGED <<gen, blob, spent, shown, explicit>>

\* Cancel all work. A response already scheduled can still call back after release.
Leave(next) ==
    /\ gen # 0 /\ (next = 0 \/ (gen = 1 /\ next = 2))
    /\ gen' = next /\ blob' = FALSE /\ status' = Empty /\ shown' = {} /\ explicit' = FALSE
    /\ retired' = retired \cup ({gen} \X Running)
    /\ spent' = 0

\* Delayed positive response. Even a matching URL in a new run cannot take its slot.
Late(token) ==
    /\ token \in retired /\ retired' = retired \ {token}
    /\ shown' = IF Design = "stale" /\ token[1] # gen THEN shown \cup {token}
                ELSE IF Design = "late" /\ token[1] = gen THEN shown \cup {token}
                ELSE shown
    /\ UNCHANGED <<gen, blob, status, spent, explicit>>

Pump == \E u \in IDs : Start(u)
Expire == \E u \in IDs : Timeout(u)
Next == KnownMime \/ Pump \/ Expire
        \/ (\E g \in {1,2} : VideoBlob(g) \/ (\E u \in IDs : Observe(g,u)))
        \/ (\E u \in IDs, b \in Bodies : Answer(u,b))
        \/ (\E next \in {0,2} : Leave(next))
        \/ (\E token \in retired : Late(token))
        \/ UNCHANGED vars

Spec == Init /\ [][Next]_vars /\ WF_vars(Pump) /\ WF_vars(Expire)
Current == \A t \in shown : t[1] = gen /\ gen # 0
Evidence == \A t \in shown : t[1] = gen => status[t[2]] \in Positive
Delivered == \A u \in IDs : status[u] \in Positive => <<gen,u>> \in shown
Bounded == spent <= Budget /\ Cardinality(Running) <= Slots
Triggered == ~blob => Running = {} /\ shown = {}
Detached == gen = 0 => status = Empty /\ ~blob /\ ~explicit /\ shown = {}
Settles == \A g \in {1,2}, u \in IDs :
    (gen = g /\ blob /\ u \in (Waiting \cup Running))
    ~> (gen # g \/ u \notin (Waiting \cup Running))
===========================================================================
