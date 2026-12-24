------------------------ MODULE PrivateDiscovery ------------------------
CONSTANT Fault
VARIABLES phase, origin, marked, trackerOnly, counter, peers, swarm, metadata, merged

vars == <<phase, origin, marked, trackerOnly, counter, peers, swarm, metadata, merged>>

\* marked: no sharing, backup or cloud service. trackerOnly: no public peer discovery.
Init ==
    /\ phase = "selected"
    /\ origin \in {"public", "private", "unknown"}
    /\ marked = (origin # "public" /\ ~(origin = "unknown" /\ Fault = "unmarked"))
    /\ trackerOnly = (origin = "private" \/ (origin = "unknown" /\ Fault = "restrictUnknown"))
    /\ counter = FALSE /\ peers = FALSE /\ swarm = FALSE /\ merged = FALSE
    /\ metadata = "unknown"

Read ==
    /\ phase \in {"selected","pending","restored"}
    /\ phase' = "reading"
    /\ counter' = (~trackerOnly \/ Fault = "counter")
    /\ peers' = (~trackerOnly \/ Fault = "reader")
    /\ UNCHANGED <<origin, marked, trackerOnly, swarm, metadata, merged>>

\* A backup entry that still carries the marker. An entry without one is an ordinary magnet here.
Import ==
    /\ phase = "selected"
    /\ phase' = IF marked /\ Fault # "import" THEN "ignored" ELSE "restored"
    /\ marked' = FALSE
    /\ trackerOnly' = FALSE
    /\ UNCHANGED <<origin, counter, peers, swarm, metadata, merged>>

Persist ==
    /\ phase = "selected"
    /\ phase' = "pending"
    /\ UNCHANGED <<origin, marked, trackerOnly, counter, peers, swarm, metadata, merged>>

Restart ==
    /\ phase \in {"pending","reading"}
    /\ phase' = "restored"
    /\ marked' = (marked /\ Fault # "restart")
    /\ trackerOnly' = (trackerOnly /\ Fault # "restart")
    /\ UNCHANGED <<origin, counter, peers, swarm, metadata, merged>>

Duplicate ==
    /\ phase = "selected"
    /\ phase' = "existing"
    /\ merged' = (~marked \/ Fault = "duplicate")
    /\ UNCHANGED <<origin, marked, trackerOnly, counter, peers, swarm, metadata>>

\* "private" and "public" are the torrent's own flag: set, or not set.
Finish ==
    /\ phase = "reading"
    /\ metadata' \in {"private","public","timeout"}
    /\ phase' = IF metadata' = "timeout" \/ (origin = "private" /\ metadata' = "public" /\ Fault = "refuseUnflagged")
                THEN "stopped" ELSE "ready"
    /\ trackerOnly' = IF metadata' = "private" THEN TRUE
                      ELSE trackerOnly /\ ~(metadata' = "public" /\ Fault = "downgrade")
    /\ marked' = IF metadata' = "timeout" \/ Fault = "keepUnknown" THEN marked \/ metadata' = "private"
                 ELSE origin = "private" \/ metadata' = "private"
    /\ UNCHANGED <<origin, counter, peers, swarm, merged>>

Hold ==
    /\ phase = "ready"
    /\ phase' = "held"
    /\ marked' = (marked /\ Fault # "held")
    /\ trackerOnly' = IF Fault = "heldDiscovery" THEN metadata = "private" ELSE trackerOnly
    /\ UNCHANGED <<origin, counter, peers, swarm, metadata, merged>>

Run ==
    /\ phase \in {"ready","held"}
    /\ phase' = "running"
    /\ swarm' = ~trackerOnly
    /\ UNCHANGED <<origin, marked, trackerOnly, counter, peers, metadata, merged>>

\* A restart, a recheck or a move gives the torrent a new session record.
Reopen ==
    /\ phase = "running"
    /\ phase' = "ready"
    /\ swarm' = FALSE
    /\ trackerOnly' = IF Fault = "reopen" THEN metadata = "private" ELSE trackerOnly
    /\ UNCHANGED <<origin, marked, counter, peers, metadata, merged>>

Cloud ==
    /\ phase \in {"selected","restored"}
    /\ (~marked \/ Fault = "cloud" \/ (phase = "restored" /\ Fault = "saved"))
    /\ phase' = "sent"
    /\ UNCHANGED <<origin, marked, trackerOnly, counter, peers, swarm, metadata, merged>>

Added == {"ready","held","running"}
ExportAllowed ==
    /\ phase \in {"pending", "reading", "restored"} \cup Added
    /\ (Fault = "export" \/ ~marked)

Next == Read \/ Import \/ Persist \/ Restart \/ Duplicate \/ Finish \/ Hold \/ Run \/ Reopen \/ Cloud
Spec == Init /\ [][Next]_vars

TrackerOnly == origin = "private" => ~(counter \/ peers)
NoDowngrade == (origin = "private" \/ metadata = "private") => ~swarm
UnflaggedAdds == (origin = "private" /\ metadata = "public") => phase \in Added
KeepTrackerLocal == origin # "public" => ~merged
LocalOnly == origin # "public" => phase # "sent"
NoPrivateExport ==
    (origin = "private" \/ metadata = "private" \/ (origin = "unknown" /\ metadata # "public")) => ~ExportAllowed
PublicWorks == (origin = "public" /\ phase = "reading") => (counter /\ peers)
UnknownDiscovers == (origin = "unknown" /\ phase = "reading") => (counter /\ peers)
UnknownPublicWorks == (origin = "unknown" /\ metadata = "public") => phase \in Added
UnknownBecomesOrdinary == (origin = "unknown" /\ metadata = "public") =>
    (ExportAllowed /\ ~trackerOnly /\ (phase = "running" => swarm))
=============================================================================
