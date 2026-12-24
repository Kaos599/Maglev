---------------------- MODULE LegacyDeclaration ----------------------
EXTENDS Naturals
CONSTANT Design

\* One registered legacy child, one normalized URL, one delayed report.
\* Each denied context isolates a single missing prerequisite.
Denied == {"loading", "hidden", "private", "disabled", "main", "isolated", "detached"}
Contexts == Denied \cup {"ready"}
Manifests == {"hls", "dash"}
Kinds == Manifests \cup {"blob", "opaque", "file"}
VARIABLES context, granted, wire, kind, declared, observed, listed, violation
vars == <<context, granted, wire, kind, declared, observed, listed, violation>>

Init == /\ context \in Contexts
        /\ granted = FALSE /\ wire = "empty" /\ kind = "none"
        /\ declared = FALSE /\ observed = FALSE /\ listed = FALSE
        /\ violation = "none"

Grant == /\ ~granted /\ (context = "ready" \/ Design = context)
         /\ granted' = TRUE
         /\ UNCHANGED <<context, wire, kind, declared, observed, listed, violation>>

\* Even a registered page-world sender can report an unsupported address.
Send(k) == /\ granted /\ wire = "empty"
           /\ wire' = "current" /\ kind' = k
           /\ UNCHANGED <<context, granted, declared, observed, listed, violation>>

Deliver ==
    LET fresh == wire = "current"
        explicit == kind \in Manifests
        accept == /\ granted /\ context = "ready"
                  /\ (fresh \/ Design = "replay")
                  /\ (explicit \/ Design = "guess")
    IN  /\ wire # "empty"
        /\ wire' = "empty" /\ kind' = "none"
        /\ declared' = (declared \/ accept)
        /\ listed' = (listed \/ (accept /\ Design # "miss"))
        /\ violation' = IF accept /\ ~fresh THEN "stale"
                        ELSE IF accept /\ ~explicit THEN "guess" ELSE violation
        /\ UNCHANGED <<context, granted, observed>>

\* An actual request for this URL can arrive before or after the declaration.
Observe == /\ context = "ready" /\ ~observed
           /\ observed' = TRUE /\ listed' = TRUE
           /\ UNCHANGED <<context, granted, wire, kind, declared, violation>>

\* Rendering a provisional row must not start a size or quality request.
AutoProbe == /\ listed /\ (observed \/ Design = "probe")
             /\ violation' = IF observed THEN violation ELSE "probe"
             /\ UNCHANGED <<context, granted, wire, kind, declared, observed, listed>>

\* Retire the old grant before accepting a fresh scan. The same URL may
\* reappear in the next visit. A queued message still carries its old grant.
Retire(reason) ==
    LET newVisit == reason \in {"history", "navigate"}
        keep == observed /\ ~newVisit
    IN  /\ context = "ready"
        /\ context' = CASE reason = "navigate" -> "loading"
                         [] reason \in {"hidden", "disabled", "detached"} -> reason
                         [] OTHER -> "ready"
        /\ granted' = (granted /\ reason = "hidden" /\ Design = "keepGrant")
        /\ wire' = IF wire = "empty" THEN "empty" ELSE "stale"
        /\ declared' = FALSE /\ observed' = keep
        /\ listed' = IF reason = "withdraw" /\ Design = "erase" THEN FALSE
                     ELSE IF reason = "withdraw" /\ Design = "ghost" THEN listed
                     ELSE keep
        /\ UNCHANGED <<kind, violation>>

\* Commit, show, re-enable, or bind a replacement child. No grant is inherited.
Ready == /\ context \in {"loading", "hidden", "disabled", "detached"}
         /\ context' = "ready"
         /\ UNCHANGED <<granted, wire, kind, declared, observed, listed, violation>>

Next == \/ Grant \/ Ready \/ Deliver \/ Observe \/ AutoProbe
        \/ \E k \in Kinds : Send(k)
        \/ \E r \in {"hidden", "disabled", "detached", "history", "navigate",
                     "withdraw", "rescan"} : Retire(r)
        \/ UNCHANGED vars

Spec == Init /\ [][Next]_vars
Consent == granted => context = "ready"
Current == violation # "stale"
Explicit == violation # "guess"
NoAutoProbe == violation # "probe"
Owners == listed = (declared \/ observed)
======================================================================
