-------------------- MODULE FoundOwnership --------------------
EXTENDS Naturals
CONSTANT DESIGN
VARIABLES stage, native, tray, oldReport, leaked
vars == <<stage,native,tray,oldReport,leaked>>
\* 1 and 2 are different frame origins for one URL. 3 is durable evidence.
Init == /\ stage = "first" /\ native = 1 /\ tray = 0
        /\ oldReport = 1 /\ leaked = FALSE
Overlap == /\ stage = "first" /\ stage' = "both"
           /\ UNCHANGED <<native,tray,oldReport,leaked>>
Release == /\ stage = "both" /\ stage' = "last"
           /\ native' = IF DESIGN = "sticky" THEN native ELSE 2
           /\ UNCHANGED <<tray,oldReport,leaked>>
Durable == /\ stage \in {"first","both","last"} /\ stage' = "durable"
           /\ native' = 3 /\ UNCHANGED <<tray,oldReport,leaked>>
Flush == /\ native # tray
         /\ tray' = IF DESIGN = "merge" /\ tray # 0 THEN tray ELSE native
         /\ UNCHANGED <<stage,native,oldReport,leaked>>
Navigate == /\ stage \in {"last","durable"} /\ native = tray
            /\ stage' = "loading" /\ native' = IF DESIGN = "agents" THEN native ELSE 0
            /\ tray' = 0
            /\ oldReport' = IF DESIGN = "early" THEN 2 ELSE oldReport
            /\ UNCHANGED leaked
Commit == /\ stage = "loading" /\ stage' = "history"
          /\ UNCHANGED <<native,tray,oldReport,leaked>>
Deliver == /\ oldReport # 0 /\ oldReport' = 0
           /\ leaked' = (leaked \/ ((oldReport = 2 \/ DESIGN = "late") /\ stage \in {"loading","history"}))
           /\ UNCHANGED <<stage,native,tray>>
Next == Overlap \/ Release \/ Durable \/ Flush \/ Navigate \/ Commit \/ Deliver \/ UNCHANGED vars
Owner == (stage = "last" => native = 2) /\ (stage = "durable" => native = 3)
Isolated == ~leaked /\ (stage \in {"loading","history"} => native = 0 /\ tray = 0)
Current == <>[](native = tray /\ oldReport = 0 /\ stage # "loading")

\* A live row and a pending callback from visit 1. A second visit may use the same URL.
VARIABLES visit, sameUrl, pending, rows, ready, fresh
visits == <<visit,sameUrl,pending,rows,ready,fresh>>
Open == /\ visit = 1 /\ sameUrl \in BOOLEAN /\ rows = {1}
        /\ pending \in {"probe","event","dom","blob"} /\ ready = TRUE /\ fresh = FALSE
ReplacePage == /\ visit = 1 /\ visit' = 2 /\ ready' = FALSE
               /\ rows' = IF sameUrl /\ DESIGN = "urlOnly" THEN rows ELSE {}
               /\ UNCHANGED <<sameUrl,pending,fresh>>
Bind == /\ visit = 2 /\ ~ready /\ ready' = TRUE
        /\ UNCHANGED <<visit,sameUrl,pending,rows,fresh>>
CompleteOld == /\ pending # "none"
               /\ LET captured == IF (DESIGN = "unbound" /\ pending \in {"probe","blob"})
                                     \/ (DESIGN = "lateBatch" /\ pending = "event")
                                     \/ (DESIGN = "wrongDom" /\ pending = "dom" /\ ~sameUrl)
                                   THEN visit ELSE 1
                  IN rows' = IF captured = visit THEN rows \cup {1} ELSE rows
               /\ pending' = "none"
               /\ UNCHANGED <<visit,sameUrl,ready,fresh>>
CurrentHit == /\ visit = 2 /\ ready /\ ~fresh /\ fresh' = TRUE
              /\ rows' = rows \cup {2}
              /\ UNCHANGED <<visit,sameUrl,pending,ready>>
VisitNext == ReplacePage \/ Bind \/ CompleteOld \/ CurrentHit \/ UNCHANGED visits
\* Each configuration exercises one projection and freezes the other.
Spec == Init /\ Open /\ sameUrl = TRUE /\ pending = "probe"
        /\ [][Next /\ UNCHANGED visits]_<<vars,visits>>
        /\ WF_vars(Flush) /\ WF_vars(Commit) /\ WF_vars(Deliver)
VisitSpec == Open /\ Init /\ [][VisitNext /\ UNCHANGED vars]_<<vars,visits>>
             /\ WF_visits(ReplacePage) /\ WF_visits(Bind)
             /\ WF_visits(CompleteOld) /\ WF_visits(CurrentHit)
OwnVisit == rows \subseteq {visit}
Rediscovered == <>[](rows = {2} /\ pending = "none")
===============================================================
