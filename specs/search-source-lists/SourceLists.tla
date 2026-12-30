-------------------------- MODULE SourceLists --------------------------
CONSTANTS Sources, Names, Fallback
VARIABLES lists, active, eligible, asked, ready, watched, draft
vars == <<lists, active, eligible, asked, ready, watched, draft>>

Background == eligible \ {"web", "adult"}
Watchable == active = "all" /\ eligible = Background
Closed == [list |-> "closed", available |-> {}]
Choices == [list: Names \cup {"all"}, available: SUBSET Sources]
TypeOK ==
  /\ draft \in Choices \cup {Closed}
  /\ ready \in BOOLEAN /\ watched \in BOOLEAN
  /\ lists \in [Names -> SUBSET Sources]
  /\ active \in Names \cup {"all"}
  /\ eligible \subseteq Sources
  /\ asked \subseteq Sources
  /\ IF active = "all" THEN TRUE ELSE lists[active] # {}

Init ==
  /\ draft = Closed
  /\ ready = TRUE
  /\ watched = FALSE
  /\ lists = [n \in Names |-> {}]
  /\ active = "all"
  /\ eligible \in SUBSET Sources
  /\ asked = {}

Save(n, ids) ==
  /\ draft = Closed
  /\ UNCHANGED draft
  /\ ids # {}
  /\ lists' = [lists EXCEPT ![n] = ids]
  /\ UNCHANGED active
  /\ asked' = {}
  /\ watched' = FALSE
  /\ ready' = (ready /\ active # n)
  /\ UNCHANGED eligible

Delete(n) ==
  /\ draft = Closed
  /\ UNCHANGED draft
  /\ lists' = [lists EXCEPT ![n] = {}]
  /\ active' = IF active = n THEN "all" ELSE active
  /\ asked' = {}
  /\ watched' = FALSE
  /\ ready' = (ready /\ active # n)
  /\ UNCHANGED eligible

Stage(choice) ==
  /\ IF choice.list = "all" THEN TRUE ELSE lists[choice.list] # {}
  /\ draft' = choice
  /\ UNCHANGED <<active, eligible, asked, watched, ready, lists>>

Dismiss ==
  /\ draft # Closed
  /\ draft' = Closed
  /\ UNCHANGED <<active, eligible, asked, watched, ready, lists>>

Apply ==
  /\ draft # Closed
  /\ active' = draft.list
  /\ eligible' = draft.available
  /\ draft' = Closed
  /\ asked' = {}
  /\ watched' = FALSE
  /\ UNCHANGED <<lists, ready>>

ChangeSources ==
  /\ draft' = Closed
  /\ eligible' \in SUBSET Sources
  /\ asked' = {}
  /\ watched' = FALSE
  /\ ready' = FALSE
  /\ UNCHANGED <<lists, active>>

Submit ==
  /\ UNCHANGED draft
  /\ ready' = TRUE
  /\ UNCHANGED <<lists, active, eligible, asked, watched>>

Watch ==
  /\ UNCHANGED draft
  /\ ready /\ Watchable /\ asked # {}
  /\ watched' = TRUE
  /\ UNCHANGED <<lists, active, eligible, asked, ready>>

Search ==
  LET subset == IF active = "all" THEN eligible ELSE eligible \cap lists[active]
  IN /\ ready
     /\ UNCHANGED <<ready, watched, draft>>
     /\ asked' = IF Fallback /\ subset = {} THEN eligible ELSE subset
     /\ UNCHANGED <<lists, active, eligible>>

Next ==
  \/ \E n \in Names : (\E ids \in SUBSET Sources : Save(n, ids)) \/ Delete(n)
  \/ \E choice \in Choices : Stage(choice)
  \/ Dismiss
  \/ Apply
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
