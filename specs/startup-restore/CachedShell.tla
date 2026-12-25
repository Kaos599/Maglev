---- MODULE CachedShell ----
EXTENDS Naturals
CONSTANT Design
VARIABLES cache, engine, now, inFlight, starts, launch, share, openedLaunch, openedShare, premature, newerUrl
vars == <<cache, engine, now, inFlight, starts, launch, share, openedLaunch, openedShare, premature, newerUrl>>

\* cache means onboarding is complete and there is a saved list.
Init == /\ cache \in BOOLEAN /\ engine = "starting" /\ now = 0
        /\ inFlight = 1 /\ starts = 1
        /\ launch \in {"absent", "waiting"} /\ share = "absent"
        /\ openedLaunch = 0 /\ openedShare = 0 /\ premature = FALSE /\ newerUrl = FALSE

Deadline == /\ now = 0 /\ now' = 15
            /\ launch' = IF Design = "pruneLaunch" /\ engine = "starting" /\ launch = "waiting"
                         THEN "lost" ELSE launch
            /\ UNCHANGED <<cache, engine, inFlight, starts, share, openedLaunch, openedShare, premature, newerUrl>>

Advance == /\ now = 15 /\ now' = 18
           /\ UNCHANGED <<cache, engine, inFlight, starts, launch, share, openedLaunch, openedShare, premature, newerUrl>>

Reply == /\ now = 18 /\ engine = "starting" /\ inFlight > 0
         /\ engine' \in {"ready", "unavailable"} /\ inFlight' = inFlight - 1
         /\ UNCHANGED <<cache, now, starts, launch, share, openedLaunch, openedShare, premature, newerUrl>>

\* A tap joins the existing start. A settled failure allows a new one.
Tap == /\ now >= 15 /\ starts < 2
       /\ (engine = "unavailable" \/ (Design = "restartPending" /\ engine = "starting"))
       /\ engine' = "starting" /\ starts' = starts + 1 /\ inFlight' = inFlight + 1
       /\ UNCHANGED <<cache, now, launch, share, openedLaunch, openedShare, premature, newerUrl>>

ReceiveShare == /\ share = "absent" /\ share' = "waiting"
                /\ UNCHANGED <<cache, engine, now, inFlight, starts, launch, openedLaunch, openedShare, premature, newerUrl>>

DirectUrl == /\ share = "waiting" /\ engine # "ready" /\ ~newerUrl
             /\ newerUrl' = TRUE
             /\ share' = IF Design = "loseUrlListener" THEN share ELSE "superseded"
             /\ UNCHANGED <<cache, engine, now, inFlight, starts, launch, openedLaunch, openedShare, premature>>

OpenLaunch == /\ engine = "ready" /\ launch = "waiting"
              /\ launch' = "opened" /\ openedLaunch' = openedLaunch + 1
              /\ UNCHANGED <<cache, engine, now, inFlight, starts, share, openedShare, premature, newerUrl>>

OpenShare == /\ share = "waiting"
             /\ (engine = "ready" \/ (Design = "consumeEarly" /\ cache /\ engine = "starting"))
             /\ share' = "opened" /\ openedShare' = openedShare + 1
             /\ premature' = (premature \/ engine # "ready")
             /\ UNCHANGED <<cache, engine, now, inFlight, starts, launch, openedLaunch, newerUrl>>

Next == Deadline \/ Advance \/ Reply \/ Tap \/ ReceiveShare \/ DirectUrl \/ OpenLaunch \/ OpenShare
Spec == Init /\ [][Next]_vars /\ WF_vars(OpenLaunch) /\ WF_vars(OpenShare)

\* A waiting engine route keeps its place in navigation, but its scene does not mount.
Surface == IF engine = "unavailable" THEN "failure"
           ELSE IF engine = "ready" THEN "live"
           ELSE IF cache /\ launch # "waiting" /\ ~(Design = "hideCache" /\ now >= 15)
                THEN "saved" ELSE "waiting"
ShowCached == (cache /\ engine = "starting" /\ launch \in {"absent", "lost"}) => Surface = "saved"
OnlyRealFailure == (Surface = "failure") <=> (engine = "unavailable")
NoLostLaunch == launch # "lost"
OneStart == inFlight <= 1
OnceReady == ~premature /\ openedLaunch <= 1 /\ openedShare <= 1
NewerUrlWins == newerUrl => openedShare = 0
DeliverWhenReady == ((engine = "ready" /\ launch = "waiting") ~> (launch = "opened"))
                /\ ((engine = "ready" /\ share = "waiting") ~> (share = "opened"))
====
