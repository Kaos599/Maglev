--------------------------- MODULE GetInfoGate ---------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, origin, html, publicProof, privacy, policy, epoch, requested, started
vars == <<phase, origin, html, publicProof, privacy, policy, epoch, requested, started>>

Init == /\ phase = "input" /\ origin \in {"tap", "share", "retry"}
        /\ html \in BOOLEAN /\ publicProof \in BOOLEAN
        /\ privacy \in {"regular", "private", "unknown"}
        /\ policy \in {"enforced", "blocked", "unknown"}
        /\ epoch = 0 /\ requested = 0 /\ started = FALSE
Submit == /\ phase = "input" /\ phase' = "waiting" /\ requested' = epoch
          /\ UNCHANGED <<origin, html, publicProof, privacy, policy, epoch, started>>
Leave == /\ phase = "waiting" /\ phase' = "left" /\ epoch' = 1
         /\ UNCHANGED <<origin, html, publicProof, privacy, policy, requested, started>>
Replace == /\ phase = "waiting" /\ phase' = "input" /\ epoch' = 1
           /\ UNCHANGED <<origin, html, publicProof, privacy, policy, requested, started>>
Resolve == /\ phase \in {"waiting", "left"} /\ ~started
           /\ ((phase = "waiting" /\ epoch = requested) \/ Design = "late")
           /\ (origin = "tap" \/ Design = "automatic")
           /\ html /\ (publicProof \/ Design = "htmlOnly")
           /\ (privacy = "regular" \/ Design = "privacy")
           /\ (policy = "enforced" \/ Design = "policy")
           /\ started' = TRUE /\ phase' = "matched"
           /\ UNCHANGED <<origin, html, publicProof, privacy, policy, epoch, requested>>
Next == Submit \/ Leave \/ Replace \/ Resolve \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
SafeStart == started => origin = "tap" /\ html /\ publicProof /\ privacy = "regular" /\ policy = "enforced" /\ epoch = requested
=============================================================================
