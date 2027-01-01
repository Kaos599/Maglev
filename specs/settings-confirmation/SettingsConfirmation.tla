------------------------ MODULE SettingsConfirmation ------------------------
EXTENDS Naturals
Items == {"schedule", "feed", "cookies", "list"}
VARIABLES saved, target, page, confirmed
vars == <<saved, target, page, confirmed>>

Init == /\ saved = Items
        /\ target = "none"
        /\ page = "browse"
        /\ confirmed = {}

Open(i) == /\ page = "browse"
           /\ i \in saved
           /\ target' = i
           /\ page' = IF i \in {"schedule", "feed"} THEN "editor" ELSE "ask"
           /\ UNCHANGED <<saved, confirmed>>

Edit == /\ page = "editor"
        /\ page' \in IF target = "schedule" THEN {"time", "ask"} ELSE {"ask"}
        /\ UNCHANGED <<saved, target, confirmed>>

Return == /\ page \in {"time", "ask"}
          /\ target \in {"schedule", "feed"}
          /\ page' = "editor"
          /\ UNCHANGED <<saved, target, confirmed>>

Close == /\ page' = "browse"
         /\ target' = "none"

Cancel == /\ (page \in {"browse", "editor"} \/ target \in {"cookies", "list"})
          /\ Close
          /\ UNCHANGED <<saved, confirmed>>

Remove == /\ page = "ask"
          /\ confirmed' = confirmed \cup {target}
          /\ saved' = saved \ {target}
          /\ Close

Next == (\E i \in Items : Open(i)) \/ Edit \/ Return \/ Cancel \/ Remove
Spec == Init /\ [][Next]_vars
OnlyConfirmedRemoved == saved = Items \ confirmed
CurrentTarget == IF page = "browse" THEN target = "none" ELSE target \in saved
TimeOnlyInSchedule == page = "time" => target = "schedule"
=============================================================================
