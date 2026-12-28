--------------------------- MODULE ClearRestart ---------------------------
(* Reopen at successive disk boundaries. An unfinished marker can precede
   unlink, follow unlink, or mask an earlier completed marker. No inference
   about the old copy is possible from an empty vault. *)
CONSTANT Broken
VARIABLES marker, vault, legacy, review, warned, busy, joined, reply, second
vars == <<marker, vault, legacy, review, warned, busy, joined, reply, second>>
Init == /\ marker \in {"none", "interrupted", "pending"}
        /\ vault \in IF marker = "interrupted" THEN {"original", "empty"} ELSE {"empty"}
        /\ legacy = TRUE /\ review = FALSE /\ warned = "none"
        /\ busy = FALSE /\ joined = FALSE /\ reply = "none" /\ second = "none"

Save == /\ vault \in {"original", "empty"} /\ reply # "done"
        /\ vault' \in {"password", "exception"}
        /\ UNCHANGED <<marker, legacy, review, warned, busy, joined, reply, second>>
Background == /\ ~busy /\ marker # "ack"
              /\ IF marker = "pending"
                    THEN /\ marker' = "ack" /\ legacy' = FALSE /\ review' = TRUE
                    ELSE /\ legacy' = (Broken # "early") /\ UNCHANGED <<marker, review>>
              /\ UNCHANGED <<vault, warned, busy, joined, reply, second>>
(* Acknowledgement does not discharge the foreground obligation. A notice
   is only valid in the process where it was shown. *)
Restart == /\ ~busy /\ marker = "ack" /\ reply # "done"
           /\ review' = (review /\ Broken # "forget") /\ warned' = "none"
           /\ reply' = "none" /\ second' = "none" /\ joined' = FALSE
           /\ UNCHANGED <<marker, vault, legacy, busy>>
Tap == /\ ~busy /\ reply # "done" /\ busy' = TRUE /\ joined' = FALSE
       /\ reply' = "none" /\ second' = "none"
       /\ UNCHANGED <<marker, vault, legacy, review, warned>>
Join == /\ busy /\ ~joined /\ joined' = TRUE
        /\ UNCHANGED <<marker, vault, legacy, review, warned, busy, reply, second>>

(* Only a separate foreground call after the notice can request another
   native Clear. A change since the notice needs a new review. *)
NeedsNotice == marker = "interrupted" \/ marker = "pending" \/ review \/ warned # "none"
Fresh == ~NeedsNotice \/ (warned = vault /\ marker # "pending")
Reply == /\ busy /\ busy' = FALSE
         /\ LET stuck == (Broken = "interrupted" /\ marker = "interrupted") \/
                         (Broken = "sticky" /\ marker = "ack")
                clear == (Fresh /\ ~stuck) \/ (Broken = "reclear" /\ review)
                finish == clear \/ marker = "pending"
            IN /\ vault' = IF clear THEN "empty" ELSE vault
               /\ marker' = IF finish THEN "ack" ELSE marker
               /\ legacy' = IF finish THEN FALSE ELSE legacy
               /\ reply' = IF clear \/ (marker' = "ack" /\ vault' = "empty") THEN "done" ELSE "notice"
               /\ warned' = IF reply' = "notice" THEN vault ELSE "none"
               /\ review' = (marker' = "ack" /\ reply' # "done")
               /\ second' = IF ~joined THEN "none" ELSE IF Broken = "double" THEN "other" ELSE reply'
         /\ UNCHANGED joined
Next == Save \/ Restart \/ Background \/ Tap \/ Join \/ Reply \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
LegacyOnlyAfterClear == ~legacy => marker = "ack"
ReviewSurvives == marker = "ack" /\ reply # "done" => review
OneReply == second = "none" \/ second = reply
Protect == [][(busy /\ ~Fresh /\ ~busy' => vault' = vault)]_vars
CanClear == [][(busy /\ Fresh /\ ~busy' => reply' = "done" /\ vault' = "empty")]_vars
=============================================================================
