---- MODULE Account ----
CONSTANT DESIGN
\* Two accounts may share a transfer ID. A transfer can point to a file that
\* already belonged to the user. Its ID never proves ownership of the file.
VARIABLES stage, reason, owner, key, captured, verified, unsafe, fileDeleted, stale
accountVars == <<stage, reason, owner, key, captured, verified, unsafe, fileDeleted, stale>>
Reads == {"resume","poll","deliver","renew"}
PollReplies == {"pollPlan","pollBad"}
Refresh == {"success","refused"} \cup PollReplies
AccountInit ==
  /\ stage = "created" /\ owner \in {"A","unknown"} /\ key = "A"
  /\ reason \in Reads \cup Refresh \cup {"cleanup","cancel","drop","stall"}
  /\ captured = "none" /\ verified = FALSE /\ unsafe = FALSE
  /\ fileDeleted = FALSE /\ stale = FALSE
Restart ==
  /\ stage = "created" /\ stage' = "restored" /\ key' = "none"
  /\ UNCHANGED <<owner, reason, captured, verified, unsafe, fileDeleted, stale>>
Capture ==
  /\ stage \in {"created","restored"}
  /\ stage' = IF reason \in Refresh THEN "publish" ELSE "verify"
  /\ key' \in (IF DESIGN \in {"unchecked","reuse"} THEN {"B"} ELSE {"A","B"})
  /\ captured' = key'
  /\ UNCHANGED <<owner, reason, verified, unsafe, fileDeleted, stale>>
Reconnect ==
  /\ stage = "publish" /\ stage' = "reconnected"
  /\ UNCHANGED <<owner, reason, key, captured, verified, unsafe, fileDeleted, stale>>
Publish ==
  /\ stage \in {"publish","reconnected"} /\ stage' = "done" /\ key' \in {key,"B","none"}
  /\ LET sameSession == (stage = "publish" /\ key' = captured)
         accepts == sameSession \/ DESIGN = "late"
                    \/ (DESIGN = "poll" /\ reason \in PollReplies)
                    \/ (DESIGN = "value" /\ reason \notin PollReplies /\ key' = captured)
     IN stale' = (accepts /\ ~sameSession)
  /\ UNCHANGED <<owner, reason, captured, verified, unsafe, fileDeleted>>
Verify ==
  /\ stage = "verify" /\ key' \in {key,"B"}
  /\ verified' \in {FALSE, owner = captured}
  /\ stage' = IF reason \in Reads
               THEN IF verified' \/ DESIGN = "reuse" THEN "read" ELSE "done"
               ELSE IF verified' \/ DESIGN = "unchecked" THEN "list" ELSE "done"
  /\ UNCHANGED <<owner, reason, captured, unsafe, fileDeleted, stale>>
Read ==
  /\ stage = "read" /\ stage' = "done"
  /\ unsafe' = (key = captured /\ (~verified \/ owner # captured))
  /\ UNCHANGED <<owner, reason, key, captured, verified, fileDeleted, stale>>
ListCopy ==
  /\ stage = "list" /\ key' \in {key,"B"} /\ stage' = "transfer"
  /\ UNCHANGED <<owner, reason, captured, verified, unsafe, fileDeleted, stale>>
DeleteStep ==
  /\ stage = "transfer" /\ stage' = "done"
  /\ LET send == key = captured \/ DESIGN = "rotated"
     IN /\ unsafe' = (send /\ (~verified \/ owner # captured \/ key # captured))
        /\ fileDeleted' = (send /\ DESIGN = "shared")
  /\ UNCHANGED <<owner, reason, key, captured, verified, stale>>
AccountStep == Restart \/ Capture \/ Reconnect \/ Publish \/ Verify \/ Read \/ ListCopy \/ DeleteStep
AccountSpec == AccountInit /\ [][AccountStep \/ (stage = "done" /\ UNCHANGED accountVars)]_accountVars
               /\ WF_accountVars(AccountStep)
MatchingOwner == ~unsafe
FilePreserved == ~fileDeleted
CurrentCache == ~stale
Settles == <>(stage = "done")
=============================================================================
