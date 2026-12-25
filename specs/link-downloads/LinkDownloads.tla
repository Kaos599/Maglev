--------------------------- MODULE LinkDownloads ---------------------------
(* Models one link download across Maglev's Rust state machine, Android's
   AutoRetryWorker, and process death:
     - native/maglev-core/src/http_dl/machine.rs (State, Event, step)
     - native/maglev-core/src/http_dl/driver.rs (handle_status, restore, SecretsLost)
     - modules/.../AutoRetryWorker.kt (retries transient error states only)

   Covers resolving, queueing, downloading, user pause, governance pause,
   transient errors, auto-retry, verifying, finished, and needs_link when
   in-memory credentials/cookies are lost on process death. *)

EXTENDS Naturals

CONSTANTS
  DESIGN  \* "shipped", "keepRunningOnSecretsLost", or "retryOverwritesUserPause"

VARIABLES
  state,            \* "none", "resolving", "queued", "downloading", "paused", "verifying", "finished", "needs_link", "error", "gone"
  pausedBy,         \* "none", "user", "rule"
  needsLogin,       \* TRUE if cookies, auth, or a secret query token were needed and kept in memory only
  secretsInMemory,  \* TRUE while in-memory headers/tokens are present
  userPausedIntent, \* ghost: the user paused the download and has not resumed it
  retries,          \* transient error counter (0..2)
  everFinished      \* ghost: TRUE once the download has reached "finished"

vars == <<state, pausedBy, needsLogin, secretsInMemory, userPausedIntent, retries, everFinished>>

TypeOK ==
  /\ state \in {"none", "resolving", "queued", "downloading", "paused",
                "verifying", "finished", "needs_link", "error", "gone"}
  /\ pausedBy \in {"none", "user", "rule"}
  /\ needsLogin \in BOOLEAN
  /\ secretsInMemory \in BOOLEAN
  /\ userPausedIntent \in BOOLEAN
  /\ retries \in 0..2
  /\ everFinished \in BOOLEAN

\* User adds a valid http(s) link.
Add ==
  /\ state = "none"
  /\ \E nl \in BOOLEAN :
       /\ state' = "resolving"
       /\ pausedBy' = "none"
       /\ needsLogin' = nl
       /\ secretsInMemory' = nl
       /\ userPausedIntent' = FALSE
       /\ retries' = 0
       /\ everFinished' = FALSE

\* Probe succeeds and admits the transfer into the queue.
ProbeOk ==
  /\ state = "resolving"
  /\ (~needsLogin \/ secretsInMemory)
  /\ state' = "queued"
  /\ pausedBy' = "none"
  /\ UNCHANGED <<needsLogin, secretsInMemory, userPausedIntent, retries, everFinished>>

\* Queue slot opens and the transfer begins fetching bytes.
StartDownload ==
  /\ state = "queued"
  /\ (~needsLogin \/ secretsInMemory)
  /\ state' = "downloading"
  /\ pausedBy' = "none"
  /\ UNCHANGED <<needsLogin, secretsInMemory, userPausedIntent, retries, everFinished>>

\* User pauses the download.
UserPause ==
  /\ state \in {"resolving", "queued", "downloading", "paused"}
  /\ ~userPausedIntent
  /\ state' = "paused"
  /\ pausedBy' = "user"
  /\ userPausedIntent' = TRUE
  /\ UNCHANGED <<needsLogin, secretsInMemory, retries, everFinished>>

\* User resumes a user-paused download.
UserResume ==
  /\ state = "paused"
  /\ userPausedIntent
  /\ (~needsLogin \/ secretsInMemory)
  /\ state' = "queued"
  /\ pausedBy' = "none"
  /\ userPausedIntent' = FALSE
  /\ UNCHANGED <<needsLogin, secretsInMemory, retries, everFinished>>

\* Governance rule (Wi-Fi only, battery, schedule, offline) holds the transfer.
GovBlock ==
  /\ state \in {"resolving", "queued", "downloading"}
  /\ state' = "paused"
  /\ pausedBy' = "rule"
  /\ UNCHANGED <<needsLogin, secretsInMemory, userPausedIntent, retries, everFinished>>

\* Governance rule clears: returns to queue (never overrides a user pause).
GovClear ==
  /\ state = "paused"
  /\ pausedBy = "rule"
  /\ ~userPausedIntent
  /\ (~needsLogin \/ secretsInMemory)
  /\ state' = "queued"
  /\ pausedBy' = "none"
  /\ UNCHANGED <<needsLogin, secretsInMemory, userPausedIntent, retries, everFinished>>

\* Transient network or 5xx/429 failure hits retryable error state.
TransientError ==
  /\ state \in {"resolving", "downloading"}
  /\ retries < 2
  /\ state' = "error"
  /\ pausedBy' = "none"
  /\ retries' = retries + 1
  /\ UNCHANGED <<needsLogin, secretsInMemory, userPausedIntent, everFinished>>

\* AutoRetryWorker retries an error download. In the rejected "retryOverwritesUserPause"
\* design, auto-retry also wakes user-paused transfers.
AutoRetry ==
  /\ (state = "error" \/ (DESIGN = "retryOverwritesUserPause" /\ state = "paused" /\ pausedBy = "user"))
  /\ (~needsLogin \/ secretsInMemory)
  /\ state' = "queued"
  /\ pausedBy' = "none"
  /\ UNCHANGED <<needsLogin, secretsInMemory, userPausedIntent, retries, everFinished>>

\* User manually retries from error.
UserRetry ==
  /\ state = "error"
  /\ (~needsLogin \/ secretsInMemory)
  /\ state' = "queued"
  /\ pausedBy' = "none"
  /\ userPausedIntent' = FALSE
  /\ UNCHANGED <<needsLogin, secretsInMemory, retries, everFinished>>

\* All bytes arrived; enter verifying before final rename.
AllBytes ==
  /\ state = "downloading"
  /\ (~needsLogin \/ secretsInMemory)
  /\ state' = "verifying"
  /\ UNCHANGED <<pausedBy, needsLogin, secretsInMemory, userPausedIntent, retries, everFinished>>

\* Verification / mux completes cleanly.
HashOk ==
  /\ state = "verifying"
  /\ state' = "finished"
  /\ pausedBy' = "none"
  /\ everFinished' = TRUE
  /\ UNCHANGED <<needsLogin, secretsInMemory, userPausedIntent, retries>>

\* Process dies and restarts: in-memory headers/cookies are wiped (`SecretsLost`).
\* Unfinished transfers needing login move to `needs_link` in the shipped machine.
ProcessDeath ==
  /\ secretsInMemory
  /\ secretsInMemory' = FALSE
  /\ IF needsLogin /\ state \in {"resolving", "queued", "downloading", "paused", "verifying"} THEN
       /\ state' = IF DESIGN = "keepRunningOnSecretsLost" THEN "queued" ELSE "needs_link"
       /\ pausedBy' = "none"
     ELSE
       /\ UNCHANGED <<state, pausedBy>>
  /\ UNCHANGED <<needsLogin, userPausedIntent, retries, everFinished>>

\* User pastes a fresh link for a download waiting in `needs_link`.
NewLink ==
  /\ state = "needs_link"
  /\ secretsInMemory' = TRUE
  /\ state' = IF userPausedIntent THEN "paused" ELSE "queued"
  /\ pausedBy' = IF userPausedIntent THEN "user" ELSE "none"
  /\ UNCHANGED <<needsLogin, userPausedIntent, retries, everFinished>>

\* User removes the transfer.
Remove ==
  /\ state \notin {"none", "gone"}
  /\ state' = "gone"
  /\ pausedBy' = "none"
  /\ userPausedIntent' = FALSE
  /\ UNCHANGED <<needsLogin, secretsInMemory, retries, everFinished>>

\* Terminal stuttering step so TLC deadlock checking stays enabled.
Done ==
  /\ state \in {"finished", "gone"}
  /\ UNCHANGED vars

Init ==
  /\ state = "none"
  /\ pausedBy = "none"
  /\ needsLogin = FALSE
  /\ secretsInMemory = FALSE
  /\ userPausedIntent = FALSE
  /\ retries = 0
  /\ everFinished = FALSE

Next ==
  \/ Add
  \/ ProbeOk
  \/ StartDownload
  \/ UserPause
  \/ UserResume
  \/ GovBlock
  \/ GovClear
  \/ TransientError
  \/ AutoRetry
  \/ UserRetry
  \/ AllBytes
  \/ HashOk
  \/ ProcessDeath
  \/ NewLink
  \/ Remove
  \/ Done

Spec == Init /\ [][Next]_vars

\* --- Rules (invariants) ---

\* When in-memory secrets/cookies were lost on process death, an active/waiting transfer
\* must stop in `needs_link` instead of staying queued or downloading without auth.
SecretsLostNeedsLink ==
  (needsLogin /\ ~secretsInMemory /\ state \notin {"none", "finished", "gone", "error"})
    => state = "needs_link"

\* A download the user paused must never move into queued, downloading, verifying, or error.
UserPauseNotAutoRetried ==
  userPausedIntent => state \in {"paused", "needs_link", "gone"}

\* Once finished, a download never regresses into an unfinished state.
FinishedStaysFinished ==
  everFinished => state \in {"finished", "gone"}
=============================================================================
