--------------------------- MODULE CreateDispatch ---------------------------
EXTENDS Naturals
\* One create on TorBox, AllDebrid, Real-Debrid, Offcloud or Premiumize, from
\* the reads before it (plan, inventory, access token) to its answer. The user
\* can cancel, disconnect or change the account at any point. A create refused
\* for its key made nothing, and is sent once more with a new token or the
\* other form of the key.
CONSTANT Design
VARIABLES step, live, sent, tries, lost, stale
vars == <<step, live, sent, tries, lost, stale>>

\* step: "read", "paced" (waiting for a turn), "wire", "refused" or "done".
\* live: the job still wants this add, on the same account and session.
\* sent: the saved record that a create may have reached the service.
\* lost: no answer came, so a transfer may exist. stale: a create left for a
\* job that had ended.
Init ==
  /\ step = "read" /\ live = TRUE /\ sent = (Design = "reserveFirst")
  /\ tries = 0 /\ lost = FALSE /\ stale = FALSE

JobEnds ==
  /\ live /\ step # "done" /\ live' = FALSE
  /\ UNCHANGED <<step, sent, tries, lost, stale>>

ReadsDone ==
  /\ step \in {"read", "refused"} /\ step' = "paced"
  /\ UNCHANGED <<live, sent, tries, lost, stale>>

Checked == Design # "reserveFirst" /\ (Design # "blindRetry" \/ tries = 0)

\* The check, the saved record and the send are one step under the job lock.
Dispatch ==
  /\ step = "paced"
  /\ IF live \/ ~Checked
       THEN /\ step' = "wire" /\ sent' = TRUE /\ tries' = tries + 1
            /\ stale' = (stale \/ ~live)
       ELSE /\ step' = "done" /\ sent' = (sent /\ Design = "keepReservation")
            /\ UNCHANGED <<tries, stale>>
  /\ UNCHANGED <<live, lost>>

KeyRefused ==
  /\ step = "wire" /\ tries = 1 /\ step' = "refused"
  /\ UNCHANGED <<live, sent, tries, lost, stale>>

\* The ID is saved, whoever the job belongs to now.
Created ==
  /\ step = "wire" /\ step' = "done" /\ sent' = FALSE
  /\ UNCHANGED <<live, tries, lost, stale>>

NoAnswer ==
  /\ step = "wire" /\ step' = "done" /\ lost' = TRUE
  /\ UNCHANGED <<live, sent, tries, stale>>

Next == JobEnds \/ ReadsDone \/ Dispatch \/ KeyRefused \/ Created \/ NoAnswer
        \/ (step = "done" /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars /\ WF_vars(ReadsDone) /\ WF_vars(Dispatch)
        /\ WF_vars(KeyRefused \/ Created \/ NoAnswer)

NoStaleCreate == ~stale
\* The record stays exactly when a create may have been accepted.
HonestRecord == step = "done" => (sent = lost)
SavedBeforeWire == step = "wire" => sent
Settles == <>(step = "done")
=============================================================================
