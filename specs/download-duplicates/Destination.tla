--------------------------- MODULE Destination ---------------------------
CONSTANT Design
VARIABLES phase, stopped, current, plan, bound, published, approved
vars == <<phase, stopped, current, plan, bound, published, approved>>
VARIABLES rowB, documentB, numberedB, sameUrl, result
lookupVars == <<rowB, documentB, numberedB, sameUrl, result>>
allVars == <<vars, lookupVars>>
Init == /\ phase = "probe" /\ stopped \in BOOLEAN /\ current = "A"
        /\ plan = "none" /\ bound = "none" /\ published = "none" /\ approved = FALSE
Probe == /\ phase = "probe"
         /\ phase' = IF stopped THEN "prompt" ELSE "choose"
         /\ stopped' = (stopped /\ Design # "auto")
         /\ plan' = IF stopped THEN "none" ELSE current
         /\ UNCHANGED <<current,bound,published,approved>>
Tap == /\ phase = "prompt" /\ approved' \in BOOLEAN
       /\ phase' = IF approved' THEN "probe" ELSE "done"
       /\ stopped' = ~approved' /\ UNCHANGED <<current,plan,bound,published>>
Switch == /\ phase \in {"choose","queued"} /\ current = "A" /\ current' = "B"
          \* The original decision ticket is for A. A newer lookup may supply a plan for B.
          /\ plan' \in (IF phase = "choose" THEN {"A","B"} ELSE {plan})
          /\ UNCHANGED <<phase,stopped,bound,published,approved>>
Decide == /\ phase = "choose"
          /\ bound' = IF ((plan = current /\ (current = "A" \/ Design = "mixed"))
                           \/ Design = "stale") THEN current ELSE "none"
          /\ phase' = IF bound' = "none" THEN "done" ELSE "queued"
          /\ UNCHANGED <<current,stopped,plan,published,approved>>
Restart == /\ phase = "queued" /\ phase' = "retry"
           /\ UNCHANGED <<current,stopped,plan,bound,published,approved>>
Publish == /\ phase \in {"queued","retry"} /\ phase' = "done"
           /\ published' = IF Design = "default" THEN current ELSE bound
           /\ UNCHANGED <<current,stopped,plan,bound,approved>>
Next == Probe \/ Tap \/ Switch \/ Decide \/ Restart \/ Publish \/ (phase = "done" /\ UNCHANGED vars)
Spec == Init /\ rowB = FALSE /\ documentB = FALSE /\ numberedB = "none" /\ sameUrl = FALSE /\ result = "pending"
        /\ [][Next /\ UNCHANGED lookupVars]_allVars /\ WF_vars(Probe) /\ WF_vars(Tap) /\ WF_vars(Decide) /\ WF_vars(Publish)
Consent == phase = "prompt" => stopped
Confirmed == bound # "none" => bound = plan /\ bound = "A"
Pinned == published # "none" => published = bound
Settles == <>(phase = "done")

\* One name in shared staging. A owns a row. B may also have a numbered row, including a signed link restored without its query.
BeginLookup == /\ rowB \in BOOLEAN /\ documentB \in BOOLEAN /\ numberedB \in {"none", "exact", "restored", "unrelated"} /\ sameUrl \in BOOLEAN
               /\ result = "pending"
ResolveName == /\ result = "pending"
               /\ result' = IF Design = "shared" /\ documentB /\ ~rowB THEN "rowA"
                            ELSE IF rowB THEN "rowB" ELSE "provider"
               /\ UNCHANGED <<rowB, documentB, numberedB, sameUrl>>
ReadTree == /\ result = "provider"
            /\ result' = IF documentB THEN "fileB"
                         ELSE IF Design # "mask" /\
                             (numberedB = "exact" \/ (numberedB = "restored" /\ Design # "literal"))
                              THEN "resumeB"
                         ELSE IF sameUrl THEN "linkA" ELSE "reserved"
            /\ UNCHANGED <<rowB, documentB, numberedB, sameUrl>>
Resolved == result \notin {"pending", "provider"}
Lookup == BeginLookup /\ Init
          /\ [][(ResolveName \/ ReadTree \/ (Resolved /\ UNCHANGED lookupVars)) /\ UNCHANGED vars]_allVars
          /\ WF_lookupVars(ResolveName) /\ WF_lookupVars(ReadTree)
SelectedOwner == Resolved =>
    IF rowB THEN result = "rowB"
    ELSE IF documentB THEN result = "fileB"
    ELSE IF numberedB \in {"exact", "restored"} THEN result = "resumeB"
    ELSE IF sameUrl THEN result = "linkA" ELSE result = "reserved"
LookupSettles == <>Resolved
====
