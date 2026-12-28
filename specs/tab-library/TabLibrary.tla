---------------------------- MODULE TabLibrary ----------------------------
(* One two-tab group. A private group, disabled history, or a sign-in
   window makes the whole group ineligible for Recently closed. *)
CONSTANT DESIGN
VARIABLES eligible, members, recent, held, stale, forgotten, selected, moved
vars == <<eligible, members, recent, held, stale, forgotten, selected, moved>>
Tabs == {"first", "last"}
Init ==
  /\ eligible \in BOOLEAN /\ members = Tabs /\ recent = FALSE
  /\ held = FALSE /\ stale = FALSE /\ forgotten = FALSE /\ selected = {} /\ moved = {}
Close(keep) ==
  /\ members = Tabs /\ members' = {}
  /\ recent' = (keep /\ (eligible \/ DESIGN = "leak"))
  /\ held' = TRUE /\ stale' = FALSE /\ forgotten' = FALSE
  /\ UNCHANGED <<eligible,selected,moved>>
Forget ==
  /\ recent /\ recent' = FALSE /\ forgotten' = TRUE
  /\ stale' = TRUE /\ held' = (DESIGN = "reuse")
  /\ UNCHANGED <<eligible,members,selected,moved>>
UndoForget ==
  /\ forgotten /\ recent' = TRUE /\ forgotten' = FALSE
  /\ UNCHANGED <<eligible,members,held,stale,selected,moved>>
Clear ==
  /\ eligible' \in BOOLEAN /\ recent' = FALSE /\ forgotten' = FALSE
  /\ stale' = TRUE /\ held' = FALSE
  /\ selected' = {} /\ moved' = {} /\ UNCHANGED members
Restore ==
  /\ recent \/ held
  /\ members' = Tabs /\ recent' = FALSE /\ held' = FALSE /\ forgotten' = FALSE
  /\ UNCHANGED <<eligible,stale,selected,moved>>
Move(ids) ==
  /\ ids # {} /\ ids \subseteq members /\ moved = {}
  /\ selected' = ids /\ moved' = IF DESIGN = "partial" THEN ids \cap {"first"} ELSE ids
  /\ members' = members \ moved'
  /\ held' = FALSE /\ stale' = FALSE /\ forgotten' = FALSE
  /\ UNCHANGED <<eligible,recent>>
UndoMove ==
  /\ moved # {}
  /\ members' = members \cup moved /\ moved' = {} /\ selected' = {}
  /\ UNCHANGED <<eligible,recent,held,stale,forgotten>>
Next == (\E keep \in BOOLEAN : Close(keep)) \/ Forget \/ UndoForget \/ Clear \/ Restore
        \/ (\E ids \in SUBSET Tabs : Move(ids)) \/ UndoMove
Spec == Init /\ [][Next]_vars
OnlyEligible == (recent \/ forgotten) => eligible
NoDuplicate == recent => members = {}
NoStaleUndo == stale => ~held
AtomicMove == selected = moved
=============================================================================
