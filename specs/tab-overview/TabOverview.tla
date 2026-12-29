------------------------------ MODULE TabOverview ------------------------------
(* TabSwitcher.tsx. One loose tab and two groups can appear in the same search.
   Membership, private sessions, deletion and Undo are checked by TabGroups. *)
CONSTANT DESIGN
VARIABLES screen, origin, groups, matches, query, results
vars == <<screen, origin, groups, matches, query, results>>
Groups == {"blue", "red"}
Views == {"tabs", "groups"}
All(gs) == gs \cup {"loose"}
Entries(view,gs,filter) ==
  IF view = "groups" /\ DESIGN # "mixed" THEN gs \cap filter ELSE All(gs) \cap filter

Init ==
  /\ screen = "closed" /\ origin = "closed" /\ groups = Groups
  /\ matches = All(Groups) /\ query = FALSE /\ results = {}

Open(v) ==
  /\ screen \in Views \cup {"closed"}
  /\ v \in Views /\ (screen = "closed" => v = "tabs")
  /\ origin' = v /\ screen' = v
  /\ results' = Entries(v,groups,matches)
  /\ UNCHANGED <<groups,matches,query>>

Search ==
  /\ screen \in Views
  /\ \E filter \in SUBSET All(Groups) :
       /\ matches' = filter /\ query' = TRUE
       /\ results' = Entries(screen,groups,filter)
  /\ UNCHANGED <<screen,origin,groups>>

Inspect(g) ==
  /\ g \in groups
  /\ (screen \in Views /\ g \in results) \/ screen = "closed"
  /\ screen' = g /\ results' = {}
  /\ UNCHANGED <<origin,groups,matches,query>>

BackOrEmpty(remaining) ==
  /\ screen \in Groups
  /\ groups' = remaining
  /\ screen' = origin
  /\ results' = IF origin = "closed" THEN {} ELSE Entries(origin,remaining,matches)
  /\ UNCHANGED <<origin,query,matches>>

Dismiss ==
  /\ screen # "closed"
  /\ screen' = "closed" /\ origin' = "closed" /\ results' = {}
  /\ matches' = All(Groups) /\ query' = FALSE
  /\ UNCHANGED groups

Next ==
  \/ \E v \in Views : Open(v)
  \/ Search
  \/ \E g \in Groups : Inspect(g)
  \/ BackOrEmpty(groups) \/ BackOrEmpty(groups \ {screen})
  \/ Dismiss

Spec == Init /\ [][Next]_vars
GroupLibrary == screen = "groups" => results = groups \cap matches
WorkingTabs == screen = "tabs" => results = All(groups) \cap matches
OnlyExistingGroups == screen \in Groups => screen \in groups
NoRetainedQuery == screen = "closed" => ~query /\ matches = All(Groups)
=============================================================================
