---- MODULE SourceFinalAdmission ----
EXTENDS Naturals
CONSTANT Design
VARIABLES disk, live, offer, phase, compared, priorDisk, priorLive, committed, native, optedIn
vars == <<disk, live, offer, phase, compared, priorDisk, priorLive, committed, native, optedIn>>
Init == /\ disk \in 0..2 /\ live \in 0..2 /\ offer \in 1..2
        /\ phase = "ready" /\ compared = 0 /\ priorDisk = 0 /\ priorLive = 0
        /\ committed = FALSE /\ native = FALSE /\ optedIn = FALSE
Compare == /\ phase = "ready" /\ offer >= disk
           /\ compared' = disk /\ phase' = "review"
           /\ UNCHANGED <<disk, live, offer, priorDisk, priorLive, committed, native, optedIn>>
External == /\ phase = "review" /\ disk' \in 0..2 /\ phase' = "save"
            /\ UNCHANGED <<live, offer, compared, priorDisk, priorLive, committed, native, optedIn>>
Finish == /\ phase = "save" /\ phase' = "done"
          /\ priorDisk' = disk /\ priorLive' = live
          /\ LET current == compared = offer
                  acceptable == offer >= disk /\ offer >= live /\ (~current \/ disk = offer)
              IN IF acceptable \/ Design = "stale"
                 THEN /\ disk' = (IF current THEN disk ELSE offer)
                      /\ live' = disk'
                      /\ committed' = TRUE /\ optedIn' = TRUE
                      /\ native' = (Design # "missedSync")
                 ELSE UNCHANGED <<disk, live, committed, optedIn, native>>
          /\ UNCHANGED <<offer, compared>>
Next == Compare \/ External \/ Finish
Spec == Init /\ [][Next]_vars
NoRollback == committed => disk >= priorDisk /\ live >= priorLive
CurrentStillExists == committed /\ compared = offer => priorDisk = offer
NativeUsesCommittedChoice == committed => native = optedIn
====
