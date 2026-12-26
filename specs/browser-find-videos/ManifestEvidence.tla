------------------------ MODULE ManifestEvidence ------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Design
VARIABLES gen, blob, status, spent, retired, shown, explicit, mixed, pieced, locked
vars == <<gen, blob, status, spent, retired, shown, explicit, mixed, pieced, locked>>

\* One frame, two successive owners, zero for a detached frame.
IDs == {"a", "b", "c", "d"}
\* c and d could be whole films a script loads for the player. The others could be playlists.
Files == {"c", "d"}
Budget == 2
Slots == 1
Empty == [u \in IDs |-> "absent"]
Waiting == {u \in IDs : status[u] = "queued"}
Running == {u \in IDs : status[u] = "reading"}
\* "asked" is a film the player asked for from start to end. A "whole" one is only guessed from its first bytes.
Film == {"whole", "asked"}
Positive == {"HLS", "DASH"} \cup Film
Bodies(u) == IF u \in Files THEN {"whole", "asked", "piece", "unknown", "failure"}
             ELSE {"HLS", "DASH", "CSS", "HTML", "unknown", "failure"}
\* A playlist of this page is known. What looks like a whole film is then a part of it.
Stream == explicit \/ \E t \in shown : t[2] \notin Files

Init == /\ gen = 1 /\ blob = FALSE /\ status = Empty /\ spent = 0
        /\ retired = {} /\ shown = {} /\ explicit = FALSE
        /\ mixed = FALSE   \* history only: a film was reported beside a known playlist
        /\ pieced = FALSE  \* a look in this generation found a piece of a stream
        /\ locked = FALSE  \* something protected played in this generation

\* Existing explicit playlist MIME reports immediately, independent of the fallback.
KnownMime == /\ gen # 0 /\ ~explicit /\ explicit' = TRUE
             /\ UNCHANGED <<gen, blob, status, spent, retired, shown, mixed, pieced, locked>>

\* Eligible non-explicit XHR/fetch URLs only. Reserve at observation, even before play.
Observe(g, u) ==
    /\ g = gen /\ gen # 0 /\ status[u] = "absent"
    /\ (spent < Budget \/ Design = "unbounded")
    /\ spent' = spent + 1 /\ status' = [status EXCEPT ![u] = "queued"]
    /\ UNCHANGED <<gen, blob, retired, shown, explicit, mixed, pieced, locked>>

VideoBlob(g) ==
    /\ g = gen /\ gen # 0 /\ ~blob /\ blob' = TRUE
    /\ UNCHANGED <<gen, status, spent, retired, shown, explicit, mixed, pieced, locked>>

Start(u) ==
    /\ gen # 0 /\ blob /\ u \in Waiting /\ Cardinality(Running) < Slots
    /\ status' = [status EXCEPT ![u] = "reading"]
    /\ UNCHANGED <<gen, blob, spent, retired, shown, explicit, mixed, pieced, locked>>

\* Classes describe actual bounded body evidence, independent of the claimed type.
Answer(u, b) ==
    LET drop == b \in Film /\ (((Stream \/ pieced) /\ Design # "piece") \/ (locked /\ Design # "keepLocked"))
        \* What was only guessed to be a film before a piece turned up was most likely the first piece.
        back == IF b = "piece" /\ Design # "keepPiece"
                THEN {t \in shown : status[t[2]] = "whole" \/ (Design = "dropAsked" /\ status[t[2]] = "asked")} ELSE {}
    IN /\ u \in Running
       /\ status' = [v \in IDs |-> IF v = u THEN (IF drop THEN "part" ELSE b)
                                  ELSE IF <<gen,v>> \in back THEN "withdrawn" ELSE status[v]]
       /\ shown' = (IF (b \in Positive /\ ~drop) \/ (Design = "guess" /\ b # "failure")
                    THEN shown \cup {<<gen,u>>} ELSE shown) \ back
       /\ mixed' = (mixed \/ (b \in Film /\ Stream /\ ~drop))
       /\ pieced' = (pieced \/ b = "piece")
       /\ UNCHANGED <<gen, blob, spent, retired, explicit, locked>>

\* The browser met encrypted media, or a player holds keys. Asking which protection the phone has is no such sign.
Protect ==
    LET films == {t \in shown : t[2] \in Files}
    IN /\ gen # 0 /\ ~locked /\ locked' = TRUE
       /\ shown' = IF Design = "keepLocked" THEN shown ELSE shown \ films
       /\ status' = [u \in IDs |-> IF <<gen,u>> \in films /\ Design # "keepLocked" THEN "withdrawn" ELSE status[u]]
       /\ UNCHANGED <<gen, blob, spent, retired, explicit, mixed, pieced>>

Timeout(u) ==
    /\ u \in Running /\ status' = [status EXCEPT ![u] = "timeout"]
    /\ retired' = retired \cup {<<gen,u>>}
    /\ UNCHANGED <<gen, blob, spent, shown, explicit, mixed, pieced, locked>>

\* Cancel all work. A response already scheduled can still call back after release.
Leave(next) ==
    /\ gen # 0 /\ (next = 0 \/ (gen = 1 /\ next = 2))
    /\ gen' = next /\ blob' = FALSE /\ status' = Empty /\ shown' = {} /\ explicit' = FALSE
    /\ retired' = retired \cup ({gen} \X Running)
    /\ spent' = 0 /\ pieced' = FALSE /\ locked' = FALSE /\ UNCHANGED mixed

\* Delayed positive response. Even a matching URL in a new run cannot take its slot.
Late(token) ==
    /\ token \in retired /\ retired' = retired \ {token}
    /\ shown' = IF Design = "stale" /\ token[1] # gen THEN shown \cup {token}
                ELSE IF Design = "late" /\ token[1] = gen THEN shown \cup {token}
                ELSE shown
    /\ UNCHANGED <<gen, blob, status, spent, explicit, mixed, pieced, locked>>

Pump == \E u \in IDs : Start(u)
Expire == \E u \in IDs : Timeout(u)
Next == KnownMime \/ Pump \/ Expire \/ Protect
        \/ (\E g \in {1,2} : VideoBlob(g) \/ (\E u \in IDs : Observe(g,u)))
        \/ (\E u \in IDs : \E b \in Bodies(u) : Answer(u,b))
        \/ (\E next \in {0,2} : Leave(next))
        \/ (\E token \in retired : Late(token))
        \/ UNCHANGED vars

Spec == Init /\ [][Next]_vars /\ WF_vars(Pump) /\ WF_vars(Expire)
Current == \A t \in shown : t[1] = gen /\ gen # 0
Evidence == \A t \in shown : t[1] = gen => status[t[2]] \in Positive
Delivered == \A u \in IDs : status[u] \in Positive => <<gen,u>> \in shown
FileAlone == ~mixed
\* After a piece, only films the player asked for from start to end are left.
PieceAlone == pieced => \A t \in shown : status[t[2]] # "whole"
LockedAlone == locked => \A t \in shown : t[2] \notin Files
\* Nothing but protected playback or leaving takes a film away that the player asked for from start to end.
AskedKept == [][\A u \in IDs : (status[u] = "asked" /\ gen' = gen /\ ~locked') => status'[u] = "asked"]_vars
Bounded == spent <= Budget /\ Cardinality(Running) <= Slots
Triggered == ~blob => Running = {} /\ shown = {}
Detached == gen = 0 => status = Empty /\ ~blob /\ ~explicit /\ shown = {}
Settles == \A g \in {1,2}, u \in IDs :
    (gen = g /\ blob /\ u \in (Waiting \cup Running))
    ~> (gen # g \/ u \notin (Waiting \cup Running))
===========================================================================
