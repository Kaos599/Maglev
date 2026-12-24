-------------------------- MODULE ArchiveHandoff --------------------------
EXTENDS Naturals
CONSTANT Design
VARIABLES phase, kind, allowed, owner, history, actions, retries, success
vars == <<phase, kind, allowed, owner, history, actions, retries, success>>

\* What the tapped address appears to name, judged by its last path segment, which is all that is known
\* before the server answers. "page" covers page types, page data, site names and numbered titles.
\* A page whose name still looks like a file ("/john.doe") counts as "otherFile": Retry opens it as a page.
IsFile == kind # "page"
Eligible == CASE Design = "archivesOnly" -> kind = "archive"
              [] Design = "anyAddress" -> TRUE
              [] OTHER -> IsFile
\* A tapped file whose request went back without an offer is the silent failure. A page just stays where it was.
Unoffered == IF IsFile THEN "missed" ELSE "closed"

Init == /\ phase = "idle" /\ kind \in {"archive", "otherFile", "page"} /\ allowed \in BOOLEAN
        /\ owner = TRUE /\ history = FALSE /\ actions = 0 /\ retries = 0
        /\ success = FALSE

Start == /\ phase = "idle" /\ phase' = "requested"
         /\ UNCHANGED <<kind, allowed, owner, history, actions, retries, success>>
Filter == /\ phase \in {"requested", "waiting"}
          /\ phase' = IF ~allowed THEN "closed"
                      ELSE IF history /\ ~Eligible THEN Unoffered
                      ELSE IF history THEN IF Design # "miss" THEN "queued" ELSE "missed"
                      ELSE "observed"
          /\ UNCHANGED <<kind, allowed, owner, history, actions, retries, success>>
Back == /\ phase \in {"requested", "observed"}
        /\ history' = TRUE
        /\ phase' = IF Design = "early" \/ (phase = "observed" /\ Eligible) THEN "queued"
                     ELSE IF phase = "requested" THEN "waiting" ELSE Unoffered
        /\ UNCHANGED <<kind, allowed, owner, actions, retries, success>>
CancelCallback == /\ phase \in {"requested", "waiting"}
                  /\ phase' = IF Design = "dropBeforeFilter" /\ Eligible /\ allowed
                              THEN "missed" ELSE phase
                  /\ UNCHANGED <<kind, allowed, owner, history, actions, retries, success>>
Timeout == /\ phase \in {"requested", "waiting", "observed", "queued"}
           /\ phase' = IF Design = "timeoutRetry" THEN "offered" ELSE "closed"
           /\ UNCHANGED <<kind, allowed, owner, history, actions, retries, success>>
Retire == /\ phase \in {"requested", "waiting", "observed", "queued", "offered"} /\ owner
          /\ owner' = FALSE
          /\ phase' = IF Design = "stale" THEN phase ELSE "closed"
          /\ UNCHANGED <<kind, allowed, history, actions, retries, success>>
Offer == /\ phase = "queued" /\ phase' = "offered"
         /\ retries' = IF Design = "automatic" THEN retries + 1 ELSE retries
         /\ UNCHANGED <<kind, allowed, owner, history, actions, success>>
Listener == /\ allowed /\ phase \in {"requested", "waiting", "observed", "queued", "offered"}
            /\ phase' = IF Design = "listenerLoses" THEN phase ELSE "closed"
            /\ success' = TRUE
            /\ UNCHANGED <<kind, allowed, owner, history, actions, retries>>
Retry == /\ phase = "offered" /\ actions' = actions + 1 /\ retries' = retries + 1
         /\ phase' = IF Design = "reusable" THEN phase ELSE "closed"
         /\ UNCHANGED <<kind, allowed, owner, history, success>>
Next == Start \/ Filter \/ Back \/ CancelCallback \/ Timeout \/ Retire \/ Offer \/ Listener \/ Retry
        \/ (phase \in {"closed", "missed"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars

BothOrders == IsFile => phase # "missed"
RecoveryEligible == phase \in {"queued", "offered"} => IsFile /\ allowed /\ history
RecoveryOwned == phase \in {"queued", "offered"} => owner
UserInitiated == retries <= actions
OneUse == retries <= 1
ListenerWins == success => phase = "closed"
=============================================================================
