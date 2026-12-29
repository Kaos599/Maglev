--------------------------- MODULE ReviewR6 ---------------------------
CONSTANT Broken
VARIABLES unlinked, newer, final, key, claim, changed, warned
vars == <<unlinked, newer, final, key, claim, changed, warned>>
Init == /\ unlinked = FALSE /\ newer = FALSE /\ final = FALSE /\ key = TRUE
        /\ claim = FALSE /\ changed = FALSE /\ warned = FALSE
Refuse == /\ ~unlinked /\ changed' = TRUE /\ UNCHANGED <<unlinked, newer, final, key, claim, warned>>
Warn == /\ changed /\ warned' = TRUE /\ UNCHANGED <<unlinked, newer, final, key, claim, changed>>
Notice == /\ warned /\ claim' = (unlinked \/ Broken = "falseClaim")
          /\ UNCHANGED <<unlinked, newer, final, key, changed, warned>>
Unlink == /\ ~changed /\ unlinked' = TRUE /\ UNCHANGED <<newer, final, key, claim, changed, warned>>
Save == /\ unlinked /\ newer' = TRUE /\ key' = TRUE /\ UNCHANGED <<unlinked, final, claim, changed, warned>>
Finish == /\ unlinked /\ ~final /\ final' = TRUE
          /\ key' = (newer \/ Broken = "keys")
          /\ UNCHANGED <<unlinked, newer, claim, changed, warned>>
Next == Refuse \/ Warn \/ Notice \/ Unlink \/ Save \/ Finish \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
Truth == claim => unlinked
Retire == final /\ ~newer => ~key
Preserve == newer => key
=============================================================================
