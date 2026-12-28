----------------------------- MODULE OldSignIns -----------------------------
(* The old list and the encrypted store are separate. A clear has a durable
   pending marker until it completes; the old list cannot be removed then. *)
CONSTANTS RememberCommit, RememberDelete, TrustFailedMarker, QuarantineUnknown, HistoricalAtStart, RequireOldErased
Accounts == {"a", "b"}
VARIABLES rows, old, committed, removed, historicalDeleted, marker, clearDone, clearReported
vars == <<rows, old, committed, removed, historicalDeleted, marker, clearDone, clearReported>>

Init == /\ rows \in {{}, {"a"}}
        /\ historicalDeleted \in (IF HistoricalAtStart THEN SUBSET Accounts ELSE {{}})
        /\ rows \cap historicalDeleted = {}
        /\ old = Accounts /\ committed \in BOOLEAN /\ removed = {}
        /\ marker = "none" /\ clearDone = FALSE /\ clearReported = FALSE

Migrate == /\ old # {} /\ ~committed /\ marker = "none" /\ ~QuarantineUnknown
           /\ rows' = rows \cup (IF RememberDelete THEN old \ removed ELSE old)
           /\ committed' = RememberCommit
           /\ UNCHANGED <<old, removed, historicalDeleted, marker, clearDone, clearReported>>

Delete(a) == /\ a \in rows
             /\ rows' = rows \ {a} /\ removed' = removed \cup {a}
             /\ UNCHANGED <<old, committed, historicalDeleted, marker, clearDone, clearReported>>

ClearBegin == /\ marker = "none" /\ marker' = "pending"
              /\ UNCHANGED <<rows, old, committed, removed, historicalDeleted, clearDone, clearReported>>

ClearFails == /\ marker = "pending"
              /\ marker' = IF TrustFailedMarker THEN "done" ELSE "pending"
              /\ UNCHANGED <<rows, old, committed, removed, historicalDeleted, clearDone, clearReported>>

ClearFinish == /\ marker = "pending"
               /\ rows' = {} /\ removed' = Accounts
               /\ marker' = "done" /\ clearDone' = TRUE
               /\ UNCHANGED <<old, committed, historicalDeleted, clearReported>>

ForgetOld == /\ old # {} /\ marker # "pending"
             /\ (committed \/ marker = "done") /\ old' = {}
             /\ UNCHANGED <<rows, committed, removed, historicalDeleted, marker, clearDone, clearReported>>

ReportClear == /\ clearDone /\ ~clearReported /\ (~RequireOldErased \/ old = {})
               /\ clearReported' = TRUE
               /\ UNCHANGED <<rows, old, committed, removed, historicalDeleted, marker, clearDone>>

Restart == UNCHANGED vars
Next == Migrate \/ (\E a \in Accounts : Delete(a)) \/ ClearBegin \/ ClearFails \/ ClearFinish \/ ForgetOld \/ ReportClear \/ Restart
Spec == Init /\ [][Next]_vars
TypeOK == /\ rows \subseteq Accounts /\ old \subseteq Accounts
          /\ {committed, clearDone, clearReported} \subseteq BOOLEAN /\ removed \subseteq Accounts /\ historicalDeleted \subseteq Accounts
          /\ marker \in {"none", "pending", "done"}
DeletedStays == rows \cap (removed \cup historicalDeleted) = {}
MarkerTruth == marker = "done" => clearDone
UnknownIsRetained == (~committed /\ marker # "done") => old = Accounts
ReportedClearErasesOld == clearReported => old = {}
=============================================================================
