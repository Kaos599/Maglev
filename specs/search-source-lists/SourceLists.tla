-------------------------- MODULE SourceLists --------------------------
CONSTANTS Sources, Names, Fallback
VARIABLES lists, active, eligible, asked, ready, watched
vars == <<lists, active, eligible, asked, ready, watched>>

Background == eligible \ {"web", "adult"}
Watchable == active = "all" /\ eligible = Background
TypeOK ==
  /\ ready \in BOOLEAN /\ watched \in BOOLEAN
  /\ lists \in [Names -> SUBSET Sources]
  /\ active \in Names \cup {"all"}
  /\ eligible \subseteq Sources
  /\ asked \subseteq Sources
  /\ IF active = "all" THEN TRUE ELSE lists[active] # {}

Init ==
  /\ ready = TRUE
  /\ watched = FALSE
  /\ lists = [n \in Names |-> {}]
  /\ active = "all"
  /\ eligible \in SUBSET Sources
  /\ asked = {}

Save(n, ids) ==
  /\ ids # {}
  /\ lists' = [lists EXCEPT ![n] = ids]
  /\ active' = n
  /\ asked' = {}
  /\ watched' = FALSE
  /\ UNCHANGED ready
  /\ UNCHANGED eligible

Delete(n) ==
  /\ lists' = [lists EXCEPT ![n] = {}]
  /\ active' = IF active = n THEN "all" ELSE active
  /\ asked' = {}
  /\ watched' = FALSE
  /\ UNCHANGED ready
  /\ UNCHANGED eligible

Pick(n) ==
  /\ IF n = "all" THEN TRUE ELSE lists[n] # {}
  /\ active' = n
  /\ asked' = {}
  /\ watched' = FALSE
  /\ UNCHANGED ready
  /\ UNCHANGED <<lists, eligible>>

ChangeSources ==
  /\ eligible' \in SUBSET Sources
  /\ asked' = {}
  /\ watched' = FALSE
  /\ ready' = FALSE
  /\ UNCHANGED <<lists, active>>

Submit ==
  /\ ready' = TRUE
  /\ UNCHANGED <<lists, active, eligible, asked, watched>>

Watch ==
  /\ ready /\ Watchable /\ asked # {}
  /\ watched' = TRUE
  /\ UNCHANGED <<lists, active, eligible, asked, ready>>

Search ==
  LET subset == IF active = "all" THEN eligible ELSE eligible \cap lists[active]
  IN /\ ready
     /\ UNCHANGED <<ready, watched>>
     /\ asked' = IF Fallback /\ subset = {} THEN eligible ELSE subset
     /\ UNCHANGED <<lists, active, eligible>>

Next ==
  \/ \E n \in Names : (\E ids \in SUBSET Sources : Save(n, ids)) \/ Delete(n)
  \/ \E n \in Names \cup {"all"} : Pick(n)
  \/ ChangeSources
  \/ Submit
  \/ Watch
  \/ Search

NoReplay == ready \/ asked = {}
WatchScope == watched => (active = "all" /\ asked = Background)
EligibleOnly == asked \subseteq eligible
MembersOnly == IF active = "all" THEN TRUE ELSE asked \subseteq lists[active]
Spec == Init /\ [][Next]_vars
=============================================================================
