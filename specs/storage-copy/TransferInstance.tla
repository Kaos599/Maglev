-------------------------- MODULE TransferInstance --------------------------
EXTENDS Integers, TLC
CONSTANT MaxInstance, CheckInstance, CheckUnfinished, PublishFailedSave, RetireOnFailure
VARIABLES current, durable, next, done, shown, request, kind, preRead, bad
vars == <<current, durable, next, done, shown, request, kind, preRead, bad>>

Init ==
    /\ current = 0 /\ durable = 0 /\ next = 1 /\ done = FALSE
    /\ shown = 0 /\ request = 0 /\ kind = "none" /\ preRead = FALSE
    /\ bad = FALSE

(* Install a fresh lifetime, or assign one to a legacy row. Save before exposing. *)
Admit ==
    /\ current \in {0, -1} /\ next <= MaxInstance
    /\ current' = next /\ durable' = next /\ next' = next + 1 /\ done' = FALSE
    /\ UNCHANGED <<shown, request, kind, preRead, bad>>

Legacy ==
    /\ current = 0 /\ current' = -1 /\ durable' = -1
    /\ UNCHANGED <<next, done, shown, request, kind, preRead, bad>>

SaveFails ==
    /\ current \in {0, -1} /\ next <= MaxInstance
    /\ IF PublishFailedSave THEN /\ current' = next /\ next' = next + 1
                            ELSE UNCHANGED <<current, next>>
    /\ UNCHANGED <<durable, done, shown, request, kind, preRead, bad>>

Show ==
    /\ current # 0 /\ shown' = IF current = -1 THEN 0 ELSE current
    /\ UNCHANGED <<current, durable, next, done, request, kind, preRead, bad>>

Capture ==
    /\ kind = "none"
    /\ kind' \in {"dialog", "undo", "notice"}
    /\ request' = shown /\ preRead' = FALSE
    /\ UNCHANGED <<current, durable, next, done, shown, bad>>

PreRead ==
    /\ kind = "notice" /\ ~done /\ current > 0 /\ preRead' = TRUE
    /\ UNCHANGED <<current, durable, next, done, shown, request, kind, bad>>

Finish ==
    /\ current > 0 /\ done' = TRUE
    /\ UNCHANGED <<current, durable, next, shown, request, kind, preRead, bad>>

Retire ==
    /\ current # 0 /\ current' = 0 /\ durable' = 0 /\ done' = FALSE
    /\ UNCHANGED <<next, shown, request, kind, preRead, bad>>

(* Download again reuses the public ID. Ordinary retry leaves identity unchanged. *)
DownloadAgain ==
    /\ current > 0 /\ done /\ next <= MaxInstance
    /\ current' = next /\ durable' = next /\ next' = next + 1 /\ done' = FALSE
    /\ UNCHANGED <<shown, request, kind, preRead, bad>>

Restart ==
    /\ current' = durable
    /\ UNCHANGED <<durable, next, done, shown, request, kind, preRead, bad>>

(* A refused session write must leave the original confirmation usable. *)
RemovalWriteFails ==
    /\ kind # "none" /\ request > 0 /\ request = current /\ current = durable
    /\ (kind = "notice" => (preRead /\ ~done))
    /\ current' = IF RetireOnFailure THEN 0 ELSE current
    /\ bad' = (bad \/ (current' # request))
    /\ kind' = "none"
    /\ UNCHANGED <<durable, next, done, shown, request, preRead>>

NativeAdmission ==
    /\ kind # "none" /\ (kind = "notice" => preRead)
    /\ LET matched == request > 0 /\ request = current /\ current = durable
           unfinished == kind # "notice" \/ ~done
           allowed == current # 0 /\ (matched \/ ~CheckInstance)
                       /\ (unfinished \/ ~CheckUnfinished)
       IN /\ bad' = (bad \/ (allowed /\ ~(matched /\ unfinished)))
          /\ IF allowed
                THEN /\ current' = 0 /\ durable' = 0 /\ done' = FALSE
                ELSE UNCHANGED <<current, durable, done>>
    /\ kind' = "none" /\ UNCHANGED <<next, shown, request, preRead>>

Next == Admit \/ Legacy \/ SaveFails \/ Show \/ Capture \/ PreRead \/ Finish
        \/ Retire \/ DownloadAgain \/ Restart \/ RemovalWriteFails \/ NativeAdmission
Spec == Init /\ [][Next]_vars
SafeRemoval == ~bad
IdentityWasSaved == current > 0 => current = durable
=============================================================================
