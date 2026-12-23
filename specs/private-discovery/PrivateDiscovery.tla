------------------------ MODULE PrivateDiscovery ------------------------
CONSTANT Fault
VARIABLES phase, origin, marked, counter, peers, metadata, merged

vars == <<phase, origin, marked, counter, peers, metadata, merged>>
restricted == origin # "public"
Init ==
    /\ phase = "selected"
    /\ origin \in {"public", "private", "unknown"}
    /\ marked = (restricted /\ ~(origin = "unknown" /\ Fault = "unmarked"))
    /\ counter = FALSE /\ peers = FALSE /\ merged = FALSE
    /\ metadata = "unknown"

Read ==
    /\ phase \in {"selected","pending","restored"}
    /\ phase' = "reading"
    /\ counter' = (~marked \/ Fault = "counter")
    /\ peers' = (~marked \/ Fault = "reader")
    /\ UNCHANGED <<origin, marked, metadata, merged>>

Import ==
    /\ phase = "selected"
    /\ phase' = IF restricted /\ Fault # "import" THEN "ignored" ELSE "restored"
    /\ marked' = FALSE
    /\ UNCHANGED <<origin, counter, peers, metadata, merged>>

Persist ==
    /\ phase = "selected"
    /\ phase' = "pending"
    /\ UNCHANGED <<origin, marked, counter, peers, metadata, merged>>

Restart ==
    /\ phase \in {"pending","reading"}
    /\ phase' = "restored"
    /\ marked' = (marked /\ Fault # "restart")
    /\ UNCHANGED <<origin, counter, peers, metadata, merged>>

Duplicate ==
    /\ phase = "selected"
    /\ phase' = "existing"
    /\ merged' = (~marked \/ Fault = "duplicate")
    /\ UNCHANGED <<origin, marked, counter, peers, metadata>>

Finish ==
    /\ phase = "reading"
    /\ metadata' \in {"private","public","timeout"}
    /\ phase' = IF metadata' = "timeout" \/ (origin = "private" /\ metadata' # "private" /\ Fault # "downgrade")
                THEN "stopped" ELSE "ready"
    /\ UNCHANGED <<origin, marked, counter, peers, merged>>

Hold ==
    /\ phase = "ready"
    /\ phase' = "held"
    /\ UNCHANGED <<origin, marked, counter, peers, metadata, merged>>

Cloud ==
    /\ phase \in {"selected","restored"}
    /\ (~marked \/ Fault = "cloud" \/ (phase = "restored" /\ Fault = "saved"))
    /\ phase' = "sent"
    /\ UNCHANGED <<origin, marked, counter, peers, metadata, merged>>

LocalOnly == restricted => phase # "sent"
PrivateMetadata == metadata = "private" /\ ~(phase = "held" /\ Fault = "held")
ExportAllowed ==
    /\ phase \in {"pending", "reading", "restored", "ready", "held"}
    /\ (Fault = "export" \/ (~marked /\ ~PrivateMetadata))
NoPrivateExport == (restricted \/ metadata = "private") => ~ExportAllowed
UnknownPublicWorks == (origin = "unknown" /\ metadata = "public") => phase \in {"ready","held"}

Next == Read \/ Import \/ Persist \/ Restart \/ Duplicate \/ Finish \/ Hold \/ Cloud
Spec == Init /\ [][Next]_vars
TrackerOnly == restricted => ~(counter \/ peers)
KeepTrackerLocal == restricted => ~merged
NoDowngrade == (origin = "private" /\ phase = "ready") => metadata = "private"
PublicWorks == (~restricted /\ phase = "reading") => (counter /\ peers)
=============================================================================
