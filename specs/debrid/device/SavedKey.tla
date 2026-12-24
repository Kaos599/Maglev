------------------------------ MODULE SavedKey ------------------------------
\* A key saved by a version that did not record whose it is. The text beside it
\* names an account, but that text can come from an earlier sign-in. Maglev asks
\* the service once and saves the key with the account the service names. Until
\* then the key stays, its jobs are held, and nobody is told to sign in.
CONSTANT Design
VARIABLES
  cached,  \* the account in the saved text: "real" or "earlier"
  accepts, \* the service still accepts the old key
  online,
  key,     \* disk: "old", "new" or "none"
  owner,   \* disk: the account recorded with the key, or "unknown"
  bad,     \* disk: the service refused the key
  check,   \* memory: "idle", "asking", "yes" or "no"
  jobs,    \* "held", "running", "signIn" or "ended"
  you      \* what you did meanwhile: "nothing", "signedIn" or "disconnected"
vars == <<cached, accepts, online, key, owner, bad, check, jobs, you>>

Init ==
  /\ cached \in {"real", "earlier"} /\ accepts \in BOOLEAN /\ online \in BOOLEAN
  /\ key = "old" /\ check = "idle" /\ you = "nothing"
  /\ owner = (IF Design = "trustSavedText" THEN cached ELSE "unknown")
  /\ bad = (Design = "askAtOnce")
  /\ jobs = CASE Design = "trustSavedText" -> "running" [] Design = "askAtOnce" -> "signIn" [] OTHER -> "held"

Unproven == key = "old" /\ owner = "unknown" /\ ~bad

GoOnline == ~online /\ online' = TRUE /\ UNCHANGED <<cached, accepts, key, owner, bad, check, jobs, you>>

Ask == /\ Unproven /\ check = "idle" /\ online /\ check' = "asking"
       /\ UNCHANGED <<cached, accepts, online, key, owner, bad, jobs, you>>

\* No connection, or the service is busy.
CannotAsk == /\ Unproven /\ check = "idle" /\ ~online /\ Design = "offlineIsRefusal"
             /\ bad' = TRUE /\ jobs' = "signIn"
             /\ UNCHANGED <<cached, accepts, online, key, owner, check, you>>

Answers == /\ check = "asking" /\ check' = (IF accepts THEN "yes" ELSE "no")
           /\ UNCHANGED <<cached, accepts, online, key, owner, bad, jobs, you>>

\* Compare and save under the account's lock. An answer about a key you replaced or removed is dropped.
Publish ==
  /\ check \in {"yes", "no"} /\ check' = "idle"
  /\ IF you = "nothing" \/ Design = "lateAnswer"
       THEN IF check = "yes"
              THEN key' = "old" /\ owner' = "real" /\ jobs' = "running" /\ UNCHANGED bad
              ELSE bad' = TRUE /\ jobs' = "signIn" /\ UNCHANGED <<key, owner>>
       ELSE UNCHANGED <<key, owner, bad, jobs>>
  /\ UNCHANGED <<cached, accepts, online, you>>

\* Jobs that find no key after a start wait a short while, then ask for a sign-in.
GraceEnds == /\ jobs = "held" /\ Design = "graceRunsOut" /\ jobs' = "signIn"
             /\ UNCHANGED <<cached, accepts, online, key, owner, bad, check, you>>

YouSignIn == /\ you = "nothing" /\ you' = "signedIn" /\ key' = "new" /\ owner' = "yours"
             /\ bad' = FALSE /\ jobs' = "running"
             /\ UNCHANGED <<cached, accepts, online, check>>

YouDisconnect == /\ you = "nothing" /\ you' = "disconnected" /\ key' = "none" /\ owner' = "unknown"
                 /\ bad' = FALSE /\ jobs' = "ended"
                 /\ UNCHANGED <<cached, accepts, online, check>>

Next == GoOnline \/ Ask \/ CannotAsk \/ Answers \/ Publish \/ GraceEnds \/ YouSignIn \/ YouDisconnect
Spec == Init /\ [][Next]_vars /\ WF_vars(GoOnline) /\ WF_vars(Ask) /\ WF_vars(Answers) /\ WF_vars(Publish)

OwnerIsFromTheService == owner # "earlier"
SignInOnlyAfterRefusal == (bad \/ jobs = "signIn") => ~accepts
YouWin == /\ you = "signedIn" => (key = "new" /\ owner = "yours" /\ ~bad)
          /\ you = "disconnected" => (key = "none" /\ jobs = "ended")
Settles == <>(jobs # "held")
=============================================================================
