---- MODULE PreviewRedirects ----
EXTENDS Naturals
VARIABLES phase, hops, permitted, held, carried
vars == <<phase, hops, permitted, held, carried>>

Init == /\ phase = "check" /\ hops = 0
        /\ permitted \in BOOLEAN /\ held = FALSE /\ carried \in BOOLEAN

Check == /\ phase = "check"
         /\ phase' = IF permitted THEN "send" ELSE "refused"
         /\ UNCHANGED <<permitted, hops, held, carried>>

Receive == /\ phase = "send"
           /\ phase' \in {"redirect", "finished"}
           /\ held' = (phase' = "redirect")
           /\ UNCHANGED <<permitted, hops, carried>>

Redirect == /\ phase = "redirect"
            /\ held' = FALSE
            /\ phase' \in IF hops < 5 THEN {"check", "refused"} ELSE {"refused"}
            /\ hops' = IF phase' = "check" THEN hops + 1 ELSE hops
            /\ permitted' \in BOOLEAN
            /\ carried' = FALSE

Next == Check \/ Receive \/ Redirect \/ (phase \in {"finished", "refused"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars
Checked == phase = "send" => permitted
Bounded == hops \in 0..5
ClosedBeforeNext == held <=> (phase = "redirect")
NoForward == hops > 0 => ~carried
====
