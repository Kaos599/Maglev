---- MODULE QuickVideoReadChoice ----
CONSTANT Design
VARIABLES phase, mode, explicit, available, submitted
vars == <<phase, mode, explicit, available, submitted>>

Picture == {"video", "all", "photo"}
Modes == Picture \cup {"audio"}

Init ==
    /\ phase = "reading" /\ mode = "video" /\ explicit = "none"
    /\ available \in {{"all", "photo", "audio"}, {"all", "photo", "video"}, Modes, {"photo"}}
    /\ submitted = "none"

Tap ==
    /\ phase = "reading"
    /\ \E m \in {"video", "audio"}: mode' = m /\ explicit' = m
    /\ UNCHANGED <<phase, available, submitted>>

Answer ==
    /\ phase = "reading" /\ phase' = "ready"
    /\ mode' = IF explicit # "none" /\ (Design = "keep" \/ (explicit = "video" /\ "video" \in available))
               THEN explicit ELSE IF "all" \in available THEN "all" ELSE "photo"
    /\ UNCHANGED <<explicit, available, submitted>>

Submit ==
    /\ phase = "ready" /\ mode \in available
    /\ phase' = "saved" /\ submitted' = mode
    /\ UNCHANGED <<mode, explicit, available>>

Next == Tap \/ Answer \/ Submit
Spec == Init /\ [][Next]_vars
KeepsChoice == explicit # "none" => (mode = explicit /\ submitted \in {"none", explicit})
====
