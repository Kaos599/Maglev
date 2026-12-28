----------------------------- MODULE Merge -----------------------------
EXTENDS FiniteSets
CONSTANT Broken
VARIABLES phase, local, snapshot, saved, issue, accepted, consent, rules, published
vars == <<phase, local, snapshot, saved, issue, accepted, consent, rules, published>>
Init == /\ phase = "read" /\ local = {"old"} /\ snapshot = {} /\ saved = {}
        /\ issue \in {"none", "read", "ambiguous"}
        /\ accepted = FALSE /\ consent = FALSE /\ rules = {"local"}
        /\ published = FALSE
Read == /\ phase = "read" /\ phase' = "check"
        /\ snapshot' = IF issue = "read" THEN {} ELSE local
        /\ UNCHANGED <<local, saved, issue, accepted, consent, rules, published>>
Edit == /\ phase = "check" /\ local = {"old"} /\ local' = {"edit"}
        /\ UNCHANGED <<phase, snapshot, saved, issue, accepted, consent, rules, published>>
Commit == /\ phase = "check" /\ phase' = "done"
          /\ accepted' = ((issue = "none" \/ Broken = issue) /\ (snapshot = local \/ Broken = "stale" \/ issue = "read"))
          /\ saved' = IF accepted' THEN snapshot \union {"new"} ELSE local
          /\ consent' = (accepted' /\ Broken = "consent")
          /\ rules' = IF accepted' THEN rules \union {"mapped"} ELSE rules
          /\ published' = (issue # "read" \/ Broken = "publish")
          /\ UNCHANGED <<local, snapshot, issue>>
Next == Read \/ Edit \/ Commit \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
PreserveEdits == phase = "done" /\ issue # "read" => saved \ {"new"} = local
RefuseUnknown == issue # "none" => ~accepted
LocalChoices == ~consent /\ "local" \in rules
NoPartialExport == issue = "read" => ~published
FreshMerge == phase = "done" /\ issue = "none" /\ snapshot = local => accepted /\ "new" \in saved /\ "mapped" \in rules
=============================================================================
