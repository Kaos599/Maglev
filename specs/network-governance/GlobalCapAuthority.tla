---- MODULE GlobalCapAuthority ----
CONSTANT Design
VARIABLE kind, phase, prefs, rust, expected
vars == <<kind, phase, prefs, rust, expected>>

Init ==
    /\ kind \in {"expired-window", "native-only", "native-only-window", "settings-kill"}
    /\ phase = IF kind = "settings-kill" THEN "change" ELSE IF kind = "native-only-window" THEN "before-window" ELSE "cold"
    /\ prefs = IF kind \in {"native-only", "native-only-window"} THEN "missing" ELSE "old-user"
    /\ rust = IF kind = "expired-window" THEN "window" ELSE "old-native"
    /\ expected = CASE kind \in {"native-only", "native-only-window"} -> "old-native"
                     [] kind = "settings-kill" -> "new-user"
                     [] OTHER -> "old-user"
Change == /\ phase = "change" /\ phase' = "before-second-call"
          /\ prefs' = IF Design = "late" THEN prefs ELSE "new-user"
          /\ rust' = "new-user" /\ UNCHANGED <<kind, expected>>
Kill == /\ phase = "before-second-call" /\ phase' = "cold"
        /\ UNCHANGED <<kind, prefs, rust, expected>>
Window ==
    /\ phase = "before-window" /\ phase' = "cold"
    /\ prefs' = IF Design = "forget" THEN prefs ELSE rust
    /\ rust' = "window" /\ UNCHANGED <<kind, expected>>
Restore == /\ phase = "cold" /\ phase' = "released"
           /\ rust' = CASE prefs # "missing" -> prefs
                       [] Design = "zero" -> "unlimited"
                       [] OTHER -> rust
           /\ UNCHANGED <<kind, prefs, expected>>
Spec == Init /\ [][Change \/ Kill \/ Window \/ Restore]_vars
CorrectCap == phase = "released" => rust = expected
====
