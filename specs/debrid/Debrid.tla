------------------------------- MODULE Debrid -------------------------------
EXTENDS Naturals

(* One torrent downloaded through the user's own debrid account (TorBox and
   AllDebrid, Real-Debrid, Offcloud or Premiumize).

   The service fetches the torrent on its own servers, then hands out a direct
   HTTPS link, which Maglev's link downloader fetches like any other link.
   Maglev never pays for anything and never needs an account; the account is
   the user's, connected in Settings, and off until they connect one.

   What can go wrong, and the reason the model exists:
   - the torrent isn't ready on the service, and waiting for it there takes one
     of the account's few active slots (TorBox free has one);
   - some services can't say whether they have a torrent without adding it
     (AllDebrid, Offcloud, Real-Debrid). A copy Maglev can prove it made comes
     off before Ask. Any other copy stays and is used when you approve;
   - an add times out, or Android closes Maglev right after sending it, and
     the next try adds the same torrent a second time;
   - the account is revoked on the service's website, its key is rotated, or
     the token can't be refreshed, and every call now answers "bad token";
   - the direct link expires, or stops working when the phone's IP changes,
     halfway through the file, and a fresh one needs the torrent still on the
     service;
   - the user disconnects the account while a job is running;
   - the torrent engine and the service end up downloading the same torrent.

   One torrent is enough: jobs share only the account, and the account's
   states are all here. Disk survives Android closing Maglev; memory doesn't.
   Every action below is one function on the debrid job store in Rust
   (native/maglev-core/src/debrid/), or one Kotlin account call, run under
   that store's one lock. Network calls happen outside the lock; the action
   is the step that applies the answer. *)

CONSTANTS
  DESIGN  \* "ships" (Debrid.cfg), or one rejected behavior named by a negative config

VARIABLES
  account,   \* at the service: "none" (not connected), "ok", or "revoked" (revoked on the website, key
             \* rotated, refresh refused). Maglev learns "revoked" only from an answer.
  stored,    \* disk (Kotlin, encrypted prefs): TRUE while the token is saved
  known,     \* disk (Kotlin, next to the token): "ok", or "bad" once a call answered "bad token"
  up,        \* TRUE while Maglev's process runs
  inEngine,  \* memory (Rust): TRUE while Rust holds the token to make calls
  kind,      \* TorBox lookup; "probe" (Real-Debrid, and AllDebrid or Offcloud when the torrent was
             \* not in the account's list just before); "ambiguousProbe" (AllDebrid or Offcloud otherwise),
             \* or Premiumize hit, new transfer or existing transfer
  job,       \* disk (Rust, maglev-debrid.json): "none", "checking", "adding", "ask", "limit", "cloud",
             \* "failed", "ready", "downloading", "signIn", "dropping", "cancelling", "cleaning",
             \* "done" or "cancelled"
  sent,      \* disk: TRUE once an add was sent and its answer (the service's id) isn't saved yet
  svcId,     \* disk: TRUE while the job holds a service ID or direct magnet
  copies,    \* at the service: how many copies of this torrent sit on the account (capped at 2)
  cached,    \* does the service already have this torrent: "unknown" before the add, then "yes" or "no".
             \* Set to "yes" once the service finishes fetching it.
  approved,  \* disk: TRUE once the user tapped "Fetch it on <service>" for this torrent
  alwaysWait,\* setting "If the service doesn't have it": TRUE for "Fetch it there"
  removeDone,\* setting "Remove from the service after download" (on by default)
  engine,    \* TRUE while Maglev's own torrent engine downloads this torrent
  range,     \* the service's file server answers Range requests (fixed per file)
  bytes,     \* disk (.part): "none", "some" or "all"
  restarted, \* ghost: TRUE once a fresh link threw away bytes a Range request could have kept
  badAnswers,\* ghost: "bad token" answers since the account was last connected (capped at 3)
  leaked,    \* ghost: TRUE once a call reached a service with no connected account
  cutEarly,  \* ghost: TRUE once Maglev deleted the service's copy while the download still needed links
  creationConfirmed, \* disk: this exact ID has a creation receipt that permits deletion
  observedUnowned    \* ghost: an ID for an unowned copy was found and must remain available

vars == <<account, stored, known, up, inEngine, kind, job, sent, svcId, copies, cached, approved,
          alwaysWait, removeDone, engine, range, bytes, restarted, badAnswers, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* Jobs where something is moving: the service or the link downloader works on the torrent.
Premiumize == kind \in {"pmHit", "pmNew", "pmExisting"}
LooksFirst == kind = "lookup" \/ Premiumize
StartedWithCopy == kind = "pmExisting"
Protected == sent \/ ~svcId \/ ~creationConfirmed

Active == {"checking", "adding", "cloud", "ready", "downloading"}
\* Maglev does not poll for files or start a child on a question. An unowned
\* copy can keep fetching independently on the service.
Stopped == {"ask", "limit", "failed", "signIn"}
\* Jobs taking their copy off the service, and where each one goes next.
Removing == {"dropping", "cancelling", "cleaning"}
After(j) == CASE j = "dropping" -> "ask" [] j = "cancelling" -> "cancelled" [] OTHER -> "done"

TypeOK ==
  /\ account \in {"none", "ok", "revoked"}
  /\ stored \in BOOLEAN
  /\ known \in {"ok", "bad"}
  /\ up \in BOOLEAN
  /\ inEngine \in BOOLEAN
  /\ kind \in {"lookup", "probe", "ambiguousProbe", "pmHit", "pmNew", "pmExisting"}
  /\ job \in {"none", "done", "cancelled"} \cup Active \cup Stopped \cup Removing
  /\ sent \in BOOLEAN
  /\ svcId \in BOOLEAN
  /\ copies \in 0..2
  /\ cached \in {"unknown", "yes", "no"}
  /\ approved \in BOOLEAN
  /\ alwaysWait \in BOOLEAN
  /\ removeDone \in BOOLEAN
  /\ engine \in BOOLEAN
  /\ range \in BOOLEAN
  /\ bytes \in {"none", "some", "all"}
  /\ restarted \in BOOLEAN
  /\ badAnswers \in 0..3
  /\ leaked \in BOOLEAN
  /\ cutEarly \in BOOLEAN
  /\ creationConfirmed \in BOOLEAN
  /\ observedUnowned \in BOOLEAN

Init ==
  /\ account = "none"
  /\ stored = FALSE
  /\ known = "ok"
  /\ up = TRUE
  /\ inEngine = FALSE
  /\ kind \in {"lookup", "probe", "ambiguousProbe", "pmHit", "pmNew", "pmExisting"}
  /\ job = "none"
  /\ sent = FALSE
  /\ svcId = FALSE
  /\ copies = IF StartedWithCopy THEN 1 ELSE 0
  /\ cached = "unknown"
  /\ approved = FALSE
  /\ alwaysWait \in BOOLEAN
  /\ removeDone \in BOOLEAN
  /\ engine = FALSE
  /\ range \in BOOLEAN
  /\ bytes = "none"
  /\ restarted = FALSE
  /\ badAnswers = 0
  /\ leaked = FALSE
  /\ cutEarly = FALSE
  /\ creationConfirmed = FALSE
  /\ observedUnowned = FALSE

AmbiguousProbeInit == Init /\ kind = "ambiguousProbe"
PremiumizeMissInit == Init /\ kind = "pmNew"

\* Where a job goes once the service has its copy and the job has the id. Ready if the service
\* has the files. Otherwise wait there only with the user's tap or the "Fetch it there"
\* setting. Keep an unowned ID in Ask. A confirmed copy added only to look comes off first.
AfterAdd(ownsCopy, waitNow) ==
  IF cached = "yes" THEN "ready"
  ELSE IF approved \/ waitNow \/ DESIGN = "autoSlot" THEN "cloud"
  ELSE IF ~ownsCopy /\ DESIGN = "retainedDrop" THEN "dropping"
  ELSE IF ~ownsCopy \/ DESIGN = "asksWithCopy" THEN "ask"
  ELSE "dropping"

\* Every call to the service goes through here. Rust makes it only while it holds the token and
\* Kotlin hasn't marked it bad. A revoked account answers "bad token": Kotlin saves "bad", the job
\* stops on "Sign in again" (a job already removing its copy just ends), and no more calls go out.
\* The rejected design leaves the job where it was, to try later.
\* `next` is what the call does when the service accepts it.
CanCall == up /\ inEngine /\ known = "ok"
Call(next) ==
  /\ leaked' = (leaked \/ account = "none")
  /\ IF account = "revoked"
       THEN /\ badAnswers' = IF badAnswers < 3 THEN badAnswers + 1 ELSE 3
            /\ IF DESIGN = "retriesBadToken"
                 THEN UNCHANGED <<known, job>>
                 ELSE /\ known' = "bad"
                      /\ job' = IF job \in {"cancelling", "cleaning"} THEN After(job) ELSE "signIn"
            /\ UNCHANGED <<sent, svcId, copies, cached, approved, bytes, restarted, cutEarly, creationConfirmed, observedUnowned>>
       ELSE next /\ UNCHANGED <<known, badAnswers>>

\* You connect the account in Settings (device code, PIN, or a pasted key), or sign in again after
\* it was revoked. Kotlin saves the token and hands it to Rust. A job stopped on "Sign in again"
\* goes back to the start: a job that already sent an add looks its copy up before anything else.
YouConnect ==
  /\ up
  /\ account \in {"none", "revoked"}
  /\ account' = "ok"
  /\ stored' = TRUE
  /\ inEngine' = TRUE
  /\ known' = "ok"
  /\ badAnswers' = 0
  /\ job' = IF job # "signIn" THEN job
            ELSE IF LooksFirst /\ ~sent /\ ~svcId THEN "checking" ELSE "adding"
  /\ UNCHANGED <<up, kind, sent, svcId, copies, cached, approved, alwaysWait, removeDone, engine, range,
                 bytes, restarted, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* You tap Disconnect. The shipped design deletes the token everywhere and stops every job on the
\* account; whatever already sits on the service stays there (the token to remove it is gone, and
\* the Disconnect sheet says so). The rejected one leaves jobs running on the copy Rust still holds.
YouDisconnect ==
  /\ up
  /\ account # "none"
  /\ account' = "none"
  /\ stored' = FALSE
  /\ known' = "ok"
  /\ IF DESIGN = "keepsJobs"
       THEN UNCHANGED <<inEngine, job>>
       ELSE /\ inEngine' = FALSE
            /\ job' = IF job \in Active \cup Stopped \cup Removing THEN "cancelled" ELSE job
  /\ UNCHANGED <<up, kind, sent, svcId, copies, cached, approved, alwaysWait, removeDone, engine, range,
                 bytes, restarted, badAnswers, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* The account stops working without Maglev knowing.
ServiceRevokes ==
  /\ account = "ok"
  /\ account' = "revoked"
  /\ UNCHANGED <<stored, known, up, inEngine, kind, job, sent, svcId, copies, cached, approved,
                 alwaysWait, removeDone, engine, range, bytes, restarted, badAnswers, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* Android closes Maglev. Rust's memory goes, including the token and the direct link; the job
\* record, the .part file and Kotlin's saved token stay.
AndroidKillsMaglev ==
  /\ up
  /\ up' = FALSE
  /\ inEngine' = FALSE
  /\ UNCHANGED <<account, stored, known, kind, job, sent, svcId, copies, cached, approved, alwaysWait,
                 removeDone, engine, range, bytes, restarted, badAnswers, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* Maglev starts again (you open it, or the service or the wait worker starts it headless). Kotlin
\* hands Rust the saved token; Rust loads the jobs. A link download that was running has lost its
\* link (it was never saved) and waits for a fresh one, keeping its bytes.
MaglevStarts ==
  /\ ~up
  /\ up' = TRUE
  /\ inEngine' = stored
  /\ job' = IF job = "downloading" THEN "ready" ELSE job
  /\ svcId' = (svcId /\ ~(DESIGN = "retainedForgotten" /\ observedUnowned /\ job = "ask"))
  /\ UNCHANGED <<account, stored, known, kind, sent, copies, cached, approved, alwaysWait,
                 removeDone, engine, range, bytes, restarted, badAnswers, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* On Add torrent you pick "<service>". Offered only while an account is connected and not marked
\* bad. Whether the service already has the torrent is fixed now, so TLC tries both. A service that
\* can look without adding starts at "checking"; one that can't goes straight to "adding".
YouAddViaDebrid(c) ==
  /\ up
  /\ job = "none"
  /\ ~engine
  /\ stored /\ known = "ok"
  /\ job' = IF LooksFirst THEN "checking" ELSE "adding"
  /\ Premiumize => ((kind = "pmHit") = (c = "yes"))
  /\ cached' = c
  /\ UNCHANGED <<account, stored, known, up, inEngine, kind, sent, svcId, copies, approved, alwaysWait,
                 removeDone, engine, range, bytes, restarted, badAnswers, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* On Add torrent you pick Maglev, as today.
YouAddWithMaglev ==
  /\ up
  /\ job = "none"
  /\ ~engine
  /\ engine' = TRUE
  /\ UNCHANGED <<account, stored, known, up, inEngine, kind, job, sent, svcId, copies, cached, approved,
                 alwaysWait, removeDone, range, bytes, restarted, badAnswers, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* TorBox answers checkcached. Nothing is added yet. Add now if it has the files or the user
\* already agreed to wait; otherwise ask.
LookupAnswers ==
  /\ job = "checking"
  /\ CanCall
  /\ Call(/\ job' = IF cached = "yes" \/ approved \/ alwaysWait \/ DESIGN = "autoSlot"
                    THEN "adding" ELSE "ask"
          /\ UNCHANGED <<sent, svcId, copies, cached, approved, bytes, restarted, cutEarly, creationConfirmed, observedUnowned>>)
  /\ UNCHANGED <<account, stored, up, inEngine, kind, alwaysWait, removeDone, engine, range>>

\* Rust saves `sent` to the job record, then sends the add (createtorrent, magnet/upload). The
\* service makes its copy. The answer may come back with the id, or be lost (timeout, or Android
\* closes Maglev). The rejected design doesn't look at `sent` and adds again after a lost answer.
\* An ID-only answer from Premiumize does not prove creation. From AllDebrid or Offcloud it does
\* only when the complete list read just before did not hold the torrent (AbsentBefore.tla).
\* While the request is on the wire, the user can switch Fetch it there to Ask.
Add ==
  /\ kind # "pmHit" \/ DESIGN = "createsOnHit"
  /\ job = "adding"
  /\ ~svcId
  /\ ~sent \/ DESIGN = "addsAgain"
  /\ CanCall
  /\ \E answered \in BOOLEAN, waitNow \in (IF alwaysWait THEN BOOLEAN ELSE {FALSE}) :
       /\ alwaysWait' = waitNow
       /\ Call(/\ sent' = ~answered
               /\ copies' = IF StartedWithCopy THEN copies ELSE IF copies < 2 THEN copies + 1 ELSE 2
               /\ svcId' = answered
               /\ creationConfirmed' = (answered /\ kind \in {"lookup", "probe"})
               /\ observedUnowned' = (observedUnowned \/ (answered /\ ~creationConfirmed' /\ copies' > 0))
               /\ job' = IF answered THEN AfterAdd(creationConfirmed', waitNow) ELSE job
               /\ UNCHANGED <<cached, approved, bytes, restarted, cutEarly>>)
  /\ UNCHANGED <<account, stored, up, inEngine, kind, removeDone, engine, range>>

\* The add is refused: every active slot is in use, or the plan's daily or monthly adds are spent.
\* Nothing is added.
AddRefused ==
  /\ (kind # "pmHit" /\ job = "adding" /\ ~svcId /\ ~sent)
     \/ (Premiumize /\ job \in {"checking", "ready"})
  /\ CanCall
  /\ Call(/\ job' = "limit"
          /\ UNCHANGED <<sent, svcId, copies, cached, approved, bytes, restarted, cutEarly, creationConfirmed, observedUnowned>>)
  /\ UNCHANGED <<account, stored, up, inEngine, kind, alwaysWait, removeDone, engine, range>>

\* A job that sent an add without saving the answer, or that comes back from "Sign in again" with
\* an id, looks its copy up by hash in the account's list before anything else. Found: keep its id
\* and go on. Not there: forget the id, so the next add is safe.
LookUpCopy ==
  /\ ~Premiumize
  /\ job = "adding"
  /\ sent \/ svcId
  /\ CanCall
  /\ Call(/\ svcId' = (copies > 0)
          /\ sent' = FALSE
          /\ creationConfirmed' = (copies > 0 /\ svcId /\ creationConfirmed)
          /\ observedUnowned' = (observedUnowned \/ (copies > 0 /\ ~creationConfirmed'))
          /\ job' = IF copies > 0 THEN AfterAdd(creationConfirmed', alwaysWait) ELSE job
          /\ UNCHANGED <<copies, cached, approved, bytes, restarted, cutEarly>>)
  /\ UNCHANGED <<account, stored, up, inEngine, kind, alwaysWait, removeDone, engine, range>>

\* A hash magnet is a local reference on a hit. Saved IDs survive sign-in.
\* Without a returned ID the service cannot reconcile by hash.
PremiumizeResume ==
  /\ Premiumize /\ job = "adding" /\ CanCall
  /\ kind = "pmHit" \/ svcId \/ sent
  /\ job' = IF sent THEN "failed" ELSE AfterAdd(creationConfirmed, alwaysWait)
  /\ svcId' = ~sent
  /\ UNCHANGED <<account, stored, known, up, inEngine, kind, sent, copies, cached, approved,
                 alwaysWait, removeDone, engine, range, bytes, restarted, badAnswers, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* An incomplete preflight fails before sending. An incomplete tree fails before starting HTTP.
PremiumizeIncomplete ==
  /\ Premiumize /\ CanCall
  /\ (job = "adding" /\ ~sent /\ ~svcId /\ kind # "pmHit") \/ job \in {"ready", "cloud"}
  /\ job' = "failed"
  /\ UNCHANGED <<account, stored, known, up, inEngine, kind, sent, svcId, copies, cached, approved,
                 alwaysWait, removeDone, engine, range, bytes, restarted, badAnswers, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* You tap "Fetch it on <service>". Poll a retained ID directly, or add if none was saved.
YouApprove ==
  LET reuse == svcId /\ ~(observedUnowned /\ DESIGN = "retainedResubmit")
  IN /\ up
     /\ job = "ask"
     /\ approved' = TRUE
     /\ svcId' = reuse
     /\ job' = IF reuse THEN "cloud" ELSE "adding"
     /\ UNCHANGED <<account, stored, known, up, inEngine, kind, sent, copies, cached, alwaysWait,
                    removeDone, engine, range, bytes, restarted, badAnswers, leaked, cutEarly,
                    creationConfirmed, observedUnowned>>

\* You tap "Try again" on a full account.
YouTryAgain ==
  /\ up
  /\ job = "limit"
  /\ job' = IF LooksFirst /\ ~sent /\ ~svcId THEN "checking" ELSE "adding"
  /\ UNCHANGED <<account, stored, known, up, inEngine, kind, sent, svcId, copies, cached, approved,
                 alwaysWait, removeDone, engine, range, bytes, restarted, badAnswers, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* Polling while the service fetches the torrent: it finishes, or gives up (dead torrent, too big,
\* refused file). The service keeps what it fetched, so cached becomes "yes".
CloudFinishes ==
  /\ job = "cloud"
  /\ CanCall
  /\ Call(job' = "ready" /\ cached' = "yes"
          /\ UNCHANGED <<sent, svcId, copies, approved, bytes, restarted, cutEarly, creationConfirmed, observedUnowned>>)
  /\ UNCHANGED <<account, stored, up, inEngine, kind, alwaysWait, removeDone, engine, range>>

CloudFails ==
  /\ job = "cloud"
  /\ CanCall
  /\ Call(job' = "failed" /\ UNCHANGED <<sent, svcId, copies, cached, approved, bytes, restarted, cutEarly, creationConfirmed, observedUnowned>>)
  /\ UNCHANGED <<account, stored, up, inEngine, kind, alwaysWait, removeDone, engine, range>>

\* Hours pass while the service fetches a slow torrent. The rejected design starts Maglev's own
\* torrent engine as well, to "help". The shipped design keeps waiting.
TimePasses ==
  /\ DESIGN = "fallsBack"
  /\ job = "cloud"
  /\ ~engine
  /\ engine' = TRUE
  /\ UNCHANGED <<account, stored, known, up, inEngine, kind, job, sent, svcId, copies, cached, approved,
                 alwaysWait, removeDone, range, bytes, restarted, badAnswers, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* Maglev asks for a direct link (requestdl, link/unlock) and hands it to the link downloader, the
\* first time or after the old link stopped working. With Range the downloader keeps its bytes
\* (refreshDownloadUrl). Rejected: removing and re-adding the download (startsOver), and deleting
\* the service's copy as soon as the first link arrives (cleansEarly).
GetLink ==
  /\ job = "ready"
  /\ svcId
  /\ CanCall
  /\ Call(/\ job' = "downloading"
          /\ bytes' = IF DESIGN = "startsOver" \/ ~range THEN "none" ELSE bytes
          /\ restarted' = (restarted \/ (range /\ bytes # "none" /\ bytes' = "none"))
          /\ IF DESIGN = "cleansEarly"
               THEN copies' = 0 /\ svcId' = FALSE /\ cutEarly' = TRUE /\ creationConfirmed' = FALSE
               ELSE UNCHANGED <<copies, svcId, cutEarly, creationConfirmed>>
          /\ UNCHANGED <<sent, cached, approved, observedUnowned>>)
  /\ UNCHANGED <<account, stored, up, inEngine, kind, alwaysWait, removeDone, engine, range>>

\* The link downloader at work. No call to the service: the file server needs no token.
BytesArrive ==
  /\ up
  /\ job = "downloading"
  /\ bytes = "none"
  /\ bytes' = "some"
  /\ UNCHANGED <<account, stored, known, up, inEngine, kind, job, sent, svcId, copies, cached, approved,
                 alwaysWait, removeDone, engine, range, restarted, badAnswers, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* The last byte arrives. With "Remove from the service after download" on, the job takes its copy
\* off the service next.
Finishes ==
  /\ up
  /\ job = "downloading"
  /\ bytes = "some"
  /\ bytes' = "all"
  /\ job' = IF removeDone /\ ~Protected THEN "cleaning" ELSE "done"
  /\ UNCHANGED <<account, stored, known, up, inEngine, kind, sent, svcId, copies, cached, approved,
                 alwaysWait, removeDone, engine, range, restarted, badAnswers, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* The link stops working: it expired, or the phone's IP changed. The downloader keeps the partial
\* file and the job fetches a fresh link. (Android closing Maglev does the same, in MaglevStarts.)
LinkStops ==
  /\ up
  /\ job = "downloading"
  /\ job' = "ready"
  /\ UNCHANGED <<account, stored, known, up, inEngine, kind, sent, svcId, copies, cached, approved,
                 alwaysWait, removeDone, engine, range, bytes, restarted, badAnswers, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* Taking the copy off the service: a copy added only to look (then ask), a cancelled job, or a
\* finished one. A sent request without a response cannot authorize deletion.
\* Without a usable token nothing is sent: a look-only copy waits for "Sign in again",
\* the others end and leave the copy (the card says so).
RemoveCopy ==
  /\ up
  /\ job \in Removing
  /\ IF CanCall /\ (~Protected \/ (DESIGN = "dropsExisting" /\ StartedWithCopy /\ svcId)
                    \/ (DESIGN = "dropsUnknown" /\ Premiumize /\ sent)
                    \/ (DESIGN = "retainedDelete" /\ observedUnowned))
       THEN Call(/\ copies' = IF (svcId \/ sent) /\ copies > 0 THEN copies - 1 ELSE copies
                 /\ svcId' = FALSE
                 /\ sent' = FALSE
                 /\ job' = After(job)
                 /\ creationConfirmed' = FALSE
                 /\ UNCHANGED <<cached, approved, bytes, restarted, cutEarly, observedUnowned>>)
       ELSE /\ job' = IF job = "dropping" THEN "signIn" ELSE After(job)
            /\ UNCHANGED <<sent, svcId, copies, cached, approved, bytes, restarted, badAnswers, leaked,
                           cutEarly, creationConfirmed, observedUnowned>>
  /\ UNCHANGED <<account, stored, known, up, inEngine, kind, alwaysWait, removeDone, engine, range>>

\* You tap "Download with Maglev instead" on a stopped job or while waiting.
\* The torrent engine takes over. Cancellation removes only a proven copy.
YouUseMaglevInstead ==
  /\ up
  /\ job \in Stopped \cup {"cloud"}
  /\ ~engine
  /\ job' = "cancelling"
  /\ engine' = TRUE
  /\ UNCHANGED <<account, stored, known, up, inEngine, kind, sent, svcId, copies, cached, approved,
                 alwaysWait, removeDone, range, bytes, restarted, badAnswers, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* You remove the transfer, or tap Cancel on a question.
YouCancel ==
  /\ up
  /\ job \in Active \cup Stopped
  /\ job' = "cancelling"
  /\ UNCHANGED <<account, stored, known, up, inEngine, kind, sent, svcId, copies, cached, approved,
                 alwaysWait, removeDone, engine, range, bytes, restarted, badAnswers, leaked, cutEarly, creationConfirmed, observedUnowned>>

\* Over. Nothing more happens to this torrent.
Over ==
  /\ job \in {"done", "cancelled"}
  /\ UNCHANGED vars

Next ==
  \/ YouConnect \/ YouDisconnect \/ ServiceRevokes
  \/ AndroidKillsMaglev \/ MaglevStarts
  \/ \E c \in {"yes", "no"} : YouAddViaDebrid(c)
  \/ YouAddWithMaglev
  \/ PremiumizeResume \/ PremiumizeIncomplete
  \/ LookupAnswers \/ Add \/ AddRefused \/ LookUpCopy \/ YouApprove \/ YouTryAgain
  \/ CloudFinishes \/ CloudFails \/ TimePasses
  \/ GetLink \/ BytesArrive \/ Finishes \/ LinkStops
  \/ RemoveCopy \/ YouUseMaglevInstead \/ YouCancel \/ Over

Spec == Init /\ [][Next]_vars

\* Rules: each one is an invariant, true in every state TLC can reach.

\* Nothing reaches a debrid service unless the user connected an account with it.
OnlyConnectedService == ~leaked

\* The service fetches a torrent it didn't have only after the user tapped "Fetch it on <service>",
\* or chose "Fetch it there" in Settings.
NoSlotWithoutTap == (job = "cloud" /\ cached # "yes") => (approved \/ alwaysWait)

\* A confirmed probe must be removed before Ask. Only a pre-existing copy
\* or a saved reference without deletion authority can remain on the account.
AskLeavesNothing ==
  job = "ask" =>
    /\ ~creationConfirmed
    /\ IF observedUnowned THEN svcId /\ copies = 1
                          ELSE copies = (IF StartedWithCopy THEN 1 ELSE 0)

RetainedCopyPreserved == observedUnowned => svcId /\ copies = 1 /\ ~creationConfirmed
RetainedSkipsProbeCleanup == observedUnowned => job # "dropping"
RetainedApprovalReusesId ==
  (up /\ job = "ask" /\ observedUnowned) =>
    ENABLED (YouApprove /\ job' = "cloud" /\ svcId' /\ copies' = copies)

\* One add per torrent: a lost answer or a restart never puts a second copy on the account.
DirectWithoutCopy == kind = "pmHit" => (copies = 0 /\ ~sent)
ExistingSurvives == kind = "pmExisting" => copies = 1
UnansweredPreserved == (Premiumize /\ sent) => (~svcId /\ copies = 1)
NoBlindDelete == (sent /\ job = "cancelling") => ~ENABLED (RemoveCopy /\ copies' < copies)
OneCopy == copies <= 1

\* A revoked or expired token gets one "bad token" answer, then the job waits for "Sign in again".
RevokedNeverLoops == badAnswers <= 1

\* A fresh link continues the file when the server supports Range; it never starts it over.
ResumeNotRestart == ~restarted

\* Maglev never deletes the service's copy while the download may still need a fresh link from it.
KeepUntilDone == ~cutEarly

\* After Disconnect no copy of the token is left and no job runs on the account.
DisconnectForgets == account = "none" => (~stored /\ ~inEngine /\ job \notin Active)

\* Maglev never runs both the direct torrent and a debrid job for the same torrent.
NoDoubleDownload == ~(engine /\ job \in Active)
=============================================================================
