------------------------------ MODULE SavedKey ------------------------------
\* A key saved by a version that did not record whose it is. The text beside it
\* names an account, but that text can come from an earlier sign-in. Maglev asks
\* the service once and saves the key with the account the service names. Until
\* then the key stays, its jobs are held, and nobody is told to sign in.
\* The service can also answer without settling it: it wants you to confirm by
\* email, it doesn't allow this network, or its answer can't be used. Asking
\* again changes nothing until you act, so you must see it and have a way on
\* other than Disconnect.
CONSTANT Design
VARIABLES
  cached,  \* the account in the saved text: "real" or "earlier"
  replies, \* what the service says about the old key: "accept", "refuse" or "unclear"
  online,
  key,     \* disk: "old", "new" or "none"
  owner,   \* disk: the account recorded with the key, or "unknown"
  bad,     \* disk: the service refused the key
  check,   \* memory: "idle", "asking", "accept", "refuse" or "unclear"
  said,    \* memory: "unclear" once such an answer is on the screen, else "nothing"
  jobs,    \* "held", "running", "signIn" or "ended"
  you      \* what you did meanwhile: "nothing", "signedIn" or "disconnected"
vars == <<cached, replies, online, key, owner, bad, check, said, jobs, you>>

Init ==
  /\ cached \in {"real", "earlier"} /\ replies \in {"accept", "refuse", "unclear"} /\ online \in BOOLEAN
  /\ key = "old" /\ check = "idle" /\ said = "nothing" /\ you = "nothing"
  /\ owner = (IF Design = "trustSavedText" THEN cached ELSE "unknown")
  /\ bad = (Design = "askAtOnce")
  /\ jobs = CASE Design = "trustSavedText" -> "running" [] Design = "askAtOnce" -> "signIn" [] OTHER -> "held"

Unproven == key = "old" /\ owner = "unknown" /\ ~bad

GoOnline == ~online /\ online' = TRUE /\ UNCHANGED <<cached, replies, key, owner, bad, check, said, jobs, you>>

Ask == /\ Unproven /\ check = "idle" /\ online /\ check' = "asking"
       /\ UNCHANGED <<cached, replies, online, key, owner, bad, said, jobs, you>>

\* No connection, or the service is busy.
CannotAsk == /\ Unproven /\ check = "idle" /\ ~online /\ Design = "offlineIsRefusal"
             /\ bad' = TRUE /\ jobs' = "signIn"
             /\ UNCHANGED <<cached, replies, online, key, owner, check, said, you>>

Answers == /\ check = "asking" /\ check' = replies
           /\ UNCHANGED <<cached, replies, online, key, owner, bad, said, jobs, you>>

\* Compare and save under the account's lock. An answer about a key you replaced or removed is dropped.
Publish ==
  /\ check \in {"accept", "refuse", "unclear"} /\ check' = "idle"
  /\ IF you = "nothing" \/ Design = "lateAnswer"
       THEN CASE check = "accept" -> /\ key' = "old" /\ owner' = "real" /\ jobs' = "running"
                                     /\ said' = "nothing" /\ UNCHANGED bad
              [] check = "refuse" \/ Design = "unclearIsRefusal" ->
                   bad' = TRUE /\ jobs' = "signIn" /\ said' = "nothing" /\ UNCHANGED <<key, owner>>
              [] OTHER -> said' = "unclear" /\ UNCHANGED <<key, owner, bad, jobs>>
       ELSE UNCHANGED <<key, owner, bad, said, jobs>>
  /\ UNCHANGED <<cached, replies, online, you>>

\* Jobs that find no key after a start wait a short while, then ask for a sign-in.
GraceEnds == /\ jobs = "held" /\ Design = "graceRunsOut" /\ jobs' = "signIn"
             /\ UNCHANGED <<cached, replies, online, key, owner, bad, check, said, you>>

\* You open the email or change the network, then check again.
YouAct == /\ said = "unclear" /\ Design # "disconnectOnly" /\ replies = "unclear" /\ replies' = "accept"
          /\ UNCHANGED <<cached, online, key, owner, bad, check, said, jobs, you>>

MaySignIn == jobs # "held" \/ Design # "disconnectOnly"

YouSignIn == /\ you = "nothing" /\ MaySignIn /\ you' = "signedIn" /\ key' = "new" /\ owner' = "yours"
             /\ bad' = FALSE /\ said' = "nothing" /\ jobs' = "running"
             /\ UNCHANGED <<cached, replies, online, check>>

YouDisconnect == /\ you = "nothing" /\ you' = "disconnected" /\ key' = "none" /\ owner' = "unknown"
                 /\ bad' = FALSE /\ said' = "nothing" /\ jobs' = "ended"
                 /\ UNCHANGED <<cached, replies, online, check>>

Next == GoOnline \/ Ask \/ CannotAsk \/ Answers \/ Publish \/ GraceEnds \/ YouAct \/ YouSignIn \/ YouDisconnect
Spec == Init /\ [][Next]_vars /\ WF_vars(GoOnline) /\ WF_vars(Ask) /\ WF_vars(Answers) /\ WF_vars(Publish)
        /\ WF_vars(YouAct)

OwnerIsFromTheService == owner # "earlier"
SignInOnlyAfterRefusal == (bad \/ jobs = "signIn") => replies = "refuse"
YouWin == /\ you = "signedIn" => (key = "new" /\ owner = "yours" /\ ~bad)
          /\ you = "disconnected" => (key = "none" /\ jobs = "ended")
WayOn == (said = "unclear" /\ jobs = "held") => MaySignIn
Settles == <>(jobs # "held")
=============================================================================
