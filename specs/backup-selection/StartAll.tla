------------------------------ MODULE StartAll ------------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES screen, generation, focus, active, owner, attempts, remaining,
          revision, displayed, credited, admitted, stale
vars == <<screen, generation, focus, active, owner, attempts, remaining,
          revision, displayed, credited, admitted, stale>>

Init == /\ screen = "done" /\ generation = 0 /\ focus = TRUE
        /\ active = 0 /\ owner = 0 /\ attempts = 0 /\ remaining = TRUE
        /\ revision = 0 /\ displayed = 0 /\ credited = 0 /\ admitted = 0
        /\ stale = FALSE

Start(version) ==
    /\ screen = "done" /\ focus /\ remaining /\ attempts < 2
    /\ version <= displayed
    /\ version = revision \/ Broken = "old-retry"
    /\ active = 0 \/ Broken = "double"
    /\ active' = active + 1 /\ attempts' = attempts + 1 /\ owner' = generation
    /\ stale' = (stale \/ (version # revision))
    /\ UNCHANGED <<screen, generation, focus, remaining, revision, displayed, credited, admitted>>

Close == /\ screen = "done" /\ generation = 0
         /\ screen' = "idle" /\ generation' = 1 /\ remaining' = FALSE
         /\ revision' = 0 /\ displayed' = 0 /\ credited' = 0 /\ admitted' = 0
         /\ UNCHANGED <<focus, active, owner, attempts, stale>>
Open == /\ screen = "idle" /\ screen' = "preview"
        /\ UNCHANGED <<generation, focus, active, owner, attempts, remaining,
                       revision, displayed, credited, admitted, stale>>
Leave == /\ focus /\ focus' = FALSE
         /\ UNCHANGED <<screen, generation, active, owner, attempts, remaining,
                        revision, displayed, credited, admitted, stale>>
Return == /\ ~focus /\ focus' = TRUE
          /\ displayed' = IF screen = "done" THEN revision ELSE displayed
          /\ UNCHANGED <<screen, generation, active, owner, attempts, remaining,
                         revision, credited, admitted, stale>>

Finish(newStarts, needsRetry) ==
    /\ active > 0 /\ active' = active - 1
    /\ IF screen = "done" /\ owner = generation
          THEN /\ revision' = revision + 1
               /\ displayed' = IF focus THEN revision' ELSE displayed
               /\ remaining' = needsRetry
               /\ admitted' = admitted + newStarts
               /\ credited' = IF Broken = "reset-credit" THEN newStarts ELSE credited + newStarts
               /\ UNCHANGED stale
          ELSE /\ UNCHANGED <<revision, remaining, admitted, credited>>
               /\ displayed' = IF Broken = "stale" THEN 1 ELSE displayed
               /\ stale' = (stale \/ (Broken = "stale"))
    /\ UNCHANGED <<screen, generation, focus, owner, attempts>>

OldAction == /\ screen # "done" /\ generation = 1 /\ Broken = "old"
             /\ stale' = TRUE
             /\ UNCHANGED <<screen, generation, focus, active, owner, attempts,
                            remaining, revision, displayed, credited, admitted>>
Next == (\E version \in 0..2: Start(version)) \/ Close \/ Open \/ Leave \/ Return
        \/ (\E newStarts \in 0..1, needsRetry \in BOOLEAN: Finish(newStarts, needsRetry))
        \/ OldAction
Spec == Init /\ [][Next]_vars
OneStart == active <= 1
NoStaleUpdate == ~stale
ShownOnlyOnResult == displayed > 0 => screen = "done"
AllStartsCounted == credited = admitted
RetryTraceAbsent == ~(revision = 2 /\ credited = 2)
=============================================================================
