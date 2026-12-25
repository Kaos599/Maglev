--------------------------- MODULE Removal ---------------------------
CONSTANT Design
VARIABLES owner, row, reservation, recheck, pending, gate, verdict
vars == <<owner, row, reservation, recheck, pending, gate, verdict>>

Handles == {"old", "new"}
Init ==
    /\ owner \in {"old", "none"}
    /\ row = TRUE
    /\ reservation = "free"
    /\ recheck = "idle"
    /\ pending = IF owner = "none" THEN "delayed" ELSE "none"
    /\ gate = "idle"
    /\ verdict = "none"

TypeOK ==
    /\ owner \in Handles \cup {"none"}
    /\ row \in BOOLEAN
    /\ reservation \in {"free", "remove", "recheck"}
    /\ recheck \in {"idle", "detached", "done"}
    /\ pending \in {"none", "delayed", "registered"}
    /\ gate \in {"idle", "checked", "done"}
    /\ verdict \in {"old", "none"}

RecheckDetaches ==
    /\ owner = "old" /\ reservation = "free" /\ recheck = "idle" /\ gate # "checked"
    /\ owner' = "none"
    /\ reservation' = IF Design = "unreservedRecheck" THEN "free" ELSE "recheck"
    /\ recheck' = "detached" /\ verdict' = "none"
    /\ UNCHANGED <<row, pending, gate>>

RecheckReadds ==
    /\ recheck = "detached" /\ owner = "none"
    /\ owner' = "new"
    /\ recheck' = "done"
    /\ reservation' = IF reservation = "recheck" THEN "free" ELSE reservation
    /\ UNCHANGED <<row, pending, gate, verdict>>

RemoveReserves ==
    /\ row /\ reservation = "free"
    /\ reservation' = "remove"
    /\ pending' = IF pending = "registered" THEN "none" ELSE pending
    /\ UNCHANGED <<owner, row, recheck, gate, verdict>>

RemoveFinishes ==
    /\ reservation = "remove"
    /\ owner' = "none" /\ row' = FALSE /\ reservation' = "free"
    /\ UNCHANGED <<recheck, pending, gate, verdict>>

FreshAdd ==
    /\ ~row /\ owner = "none" /\ reservation = "free" /\ recheck = "idle"
    /\ owner' = "new" /\ row' = TRUE /\ recheck' = "done" /\ verdict' = "none"
    /\ UNCHANGED <<reservation, pending, gate>>

\* The caller already took a copy of a pending row before it got here.
PendingRegisters ==
    /\ pending = "delayed" /\ row /\ owner = "none" /\ recheck = "idle"
    /\ IF Design = "lateRegistration" THEN TRUE ELSE reservation # "remove"
    /\ pending' = "registered"
    /\ UNCHANGED <<owner, row, reservation, recheck, gate, verdict>>

GateChecks ==
    /\ gate = "idle" /\ owner = "old" /\ reservation = "free"
    /\ gate' = "checked"
    /\ UNCHANGED <<owner, row, reservation, recheck, pending, verdict>>

GatePublishes ==
    /\ gate = "checked" /\ row
    /\ gate' = "done"
    /\ verdict' =
        IF Design = "staleVerdict" \/ (owner = "old" /\ reservation = "free")
        THEN "old" ELSE verdict
    /\ UNCHANGED <<owner, row, reservation, recheck, pending>>

Next ==
    \/ RecheckDetaches \/ RecheckReadds \/ RemoveReserves \/ RemoveFinishes
    \/ FreshAdd \/ PendingRegisters \/ GateChecks \/ GatePublishes
Spec == Init /\ [][Next]_vars

\* The recheck can't publish its handle without the row it detached from.
RecheckKeepsRow == recheck = "detached" => row
\* Removal owns task cancellation until the row and its sidecars are gone.
RemovalOwnsRegistration == reservation = "remove" => pending # "registered"
\* Reset an accepted verdict when the handle changes. A late verdict can't tag the new one.
CurrentHandleOwnsVerdict == verdict = "old" => owner # "new"
=======================================================================
