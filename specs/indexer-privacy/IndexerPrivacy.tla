--------------------------- MODULE IndexerPrivacy ---------------------------

CONSTANT Design

\* privateFile has no tracker but has its own .torrent link; privateMissing has neither.
\* unknownBare comes from an indexer that omits privacy and gives no tracker.
Sources == {"public", "unknownBare", "privateMissing", "privateFile", "privateTracked"}
Actionable == Sources \ {"privateMissing"}
NoSource == "none"

VARIABLES seen, cached, phase, closing, ack, hiddenBeforeRetry, prepared, admission,
          scope, retried, originalAfterRetry, speculative, retired

vars == <<seen, cached, phase, closing, ack, hiddenBeforeRetry, prepared, admission,
          scope, retried, originalAfterRetry, speculative, retired>>

Scopes == {"publicOnly", "customPending", "customChallenged", "customComplete", "unknown", "listMirror"}
OriginalSnapshot == <<scope, retried, originalAfterRetry, speculative, retired>>

Winner(rows) ==
    IF "privateTracked" \in rows THEN "privateTracked"
    ELSE IF "privateFile" \in rows THEN "privateFile"
    ELSE IF "privateMissing" \in rows THEN "privateMissing"
    ELSE IF "unknownBare" \in rows THEN "unknownBare"
    ELSE IF "public" \in rows THEN "public"
    ELSE NoSource

NoAdmission == [winner |-> NoSource, source |-> NoSource,
                reused |-> NoSource, overlap |-> FALSE, action |-> "none"]

Init ==
    /\ seen = {}
    /\ scope \in Scopes
    /\ retried = FALSE
    /\ originalAfterRetry = FALSE
    /\ speculative = FALSE
    /\ cached = NoSource
    /\ phase = "empty"
    /\ closing = FALSE
    /\ ack = FALSE
    /\ hiddenBeforeRetry = FALSE
    /\ prepared = NoSource
    /\ retired = FALSE
    /\ admission = NoAdmission

\* A private marker without seeds can be hidden while alone. Keep it when merging a challenged retry.
Arrive ==
    \E rows \in SUBSET (Sources \ seen):
        /\ rows # {}
        /\ (scope # "publicOnly" \/ rows = {"public"})
        /\ seen' = seen \cup rows
        /\ closing' = (closing \/ (phase = "pending" /\ cached # Winner(seen')))
        /\ hiddenBeforeRetry' = (hiddenBeforeRetry \/ (seen = {"privateMissing"} /\ "public" \in rows))
        /\ UNCHANGED <<cached, phase, ack, prepared, admission, OriginalSnapshot>>

RetryPrivate ==
    /\ scope = "customChallenged"
    /\ ~retried
    /\ seen' = seen \cup {"privateMissing"}
    /\ retried' = TRUE
    /\ closing' = (closing \/ (phase = "pending" /\ cached # Winner(seen')))
    /\ UNCHANGED <<scope, cached, phase, ack, hiddenBeforeRetry, prepared, admission, originalAfterRetry, speculative, retired>>

SlowOriginalSnapshot ==
    /\ retried
    /\ ~originalAfterRetry
    /\ seen' = seen \cup {"public"}
    /\ originalAfterRetry' = TRUE
    /\ UNCHANGED <<scope, retried, cached, phase, closing, ack, hiddenBeforeRetry, prepared, admission, speculative, retired>>

\* A lookup issued in the old public query can still be pending after the new query begins.
EnterMirrorQuery ==
    /\ scope = "publicOnly"
    /\ cached = "public"
    /\ scope' = "listMirror"
    /\ seen' = {}
    /\ prepared' = NoSource
    /\ admission' = NoAdmission
    /\ retired' = TRUE
    /\ closing' = (phase = "pending")
    /\ UNCHANGED <<cached, phase, ack, hiddenBeforeRetry, retried, originalAfterRetry, speculative>>

CanReplace == phase # "pending" /\ ~closing
ReplacementAllowed == CanReplace \/ (Design = "ackOnly" /\ closing /\ ack)

Prefetch ==
    /\ Winner(seen) \in Actionable
    /\ (scope = "publicOnly" \/ Design \in {"hashCache", "ackOnly", "allowSpeculation"} \/
        (scope = "listMirror" /\ Design = "allowListMirror"))
    /\ cached # Winner(seen)
    /\ ReplacementAllowed
    /\ cached' = Winner(seen)
    /\ phase' = "pending"
    /\ closing' = FALSE
    /\ ack' = FALSE
    /\ admission' = [admission EXCEPT !.overlap = ~CanReplace]
    /\ speculative' = (scope # "publicOnly")
    /\ retired' = FALSE
    /\ UNCHANGED <<seen, hiddenBeforeRetry, prepared, scope, retried, originalAfterRetry>>

Finish ==
    /\ phase = "pending"
    /\ phase' = "complete"
    /\ UNCHANGED <<seen, cached, closing, ack, hiddenBeforeRetry, prepared, admission, OriginalSnapshot>>

\* A reply can arrive before the old lookup unwinds or even registers. It does not change phase.
CancelReply ==
    /\ closing
    /\ ~ack
    /\ ack' = TRUE
    /\ UNCHANGED <<seen, cached, phase, closing, hiddenBeforeRetry, prepared, admission, OriginalSnapshot>>

Retire ==
    /\ closing
    /\ ack
    /\ phase = "complete"
    /\ cached' = NoSource
    /\ phase' = "empty"
    /\ closing' = FALSE
    /\ ack' = FALSE
    /\ UNCHANGED <<seen, hiddenBeforeRetry, prepared, admission, OriginalSnapshot>>

Prepare ==
    /\ Winner(seen) # NoSource
    /\ prepared' = Winner(seen)
    /\ UNCHANGED <<seen, cached, phase, closing, ack, hiddenBeforeRetry, admission, OriginalSnapshot>>

Commit(kind) ==
    LET winner == Winner(seen)
        selected == IF Design = "stalePreview" THEN prepared
                    ELSE IF winner = "privateMissing" /\
                        ((Design = "dropHidden" /\ hiddenBeforeRetry) \/
                         (Design = "loseRetry" /\ originalAfterRetry))
                         THEN "public" ELSE winner
        candidate == IF Design = "requireTracker" /\ selected \in {"privateFile", "unknownBare"} THEN NoSource
                     ELSE IF selected \in Actionable THEN selected
                     ELSE IF Design = "fallback" /\ "public" \in seen THEN "public"
                     ELSE NoSource
        source == IF kind = "share" /\ ((Design # "unsafeShare" /\ candidate # "public") \/
                                  (Design # "allowListMirror" /\ scope = "listMirror"))
                  THEN NoSource ELSE candidate
        reused == IF kind = "add" /\ source # NoSource /\ (cached = source \/ Design = "hashCache") /\ (~retired \/ Design = "reusePrevious")
                  THEN cached ELSE NoSource
        replaces == kind = "add" /\ source # NoSource /\ reused = NoSource
    IN /\ prepared # NoSource
       /\ (~replaces \/ ReplacementAllowed)
       /\ admission' = [winner |-> winner, source |-> source, reused |-> reused,
                         overlap |-> replaces /\ ~CanReplace, action |-> kind]
       /\ prepared' = NoSource
       /\ UNCHANGED <<seen, cached, phase, closing, ack, hiddenBeforeRetry, OriginalSnapshot>>

Spec == Init /\ [][Arrive \/ RetryPrivate \/ SlowOriginalSnapshot \/ EnterMirrorQuery \/ Prefetch \/ Finish \/ CancelReply \/ Retire \/ Prepare \/
                   Commit("add") \/ Commit("share")]_vars

TypeOK ==
    /\ seen \subseteq Sources
    /\ scope \in Scopes
    /\ retried \in BOOLEAN
    /\ originalAfterRetry \in BOOLEAN
    /\ speculative \in BOOLEAN
    /\ retired \in BOOLEAN
    /\ cached \in Actionable \cup {NoSource}
    /\ phase \in {"empty", "pending", "complete"}
    /\ closing \in BOOLEAN
    /\ ack \in BOOLEAN
    /\ hiddenBeforeRetry \in BOOLEAN
    /\ prepared \in Sources \cup {NoSource}
    /\ (phase = "empty") = (cached = NoSource)
    /\ admission \in [winner : Sources \cup {NoSource},
                      source : Actionable \cup {NoSource},
                      reused : Actionable \cup {NoSource}, overlap : BOOLEAN, action : {"none", "add", "share"}]

PrivateWithoutTrackerBlocksAdd ==
    admission.winner = "privateMissing" => admission.source = NoSource

OpenKeepsSelectedSource ==
    (admission.action = "add" /\ admission.winner \in Actionable) => admission.source = admission.winner

PrefetchMatchesAdd ==
    admission.reused # NoSource => admission.reused = admission.source

ReplacementWaitsForSettle == ~admission.overlap

NoSpeculativePrefetch == ~speculative

ShareOnlyPublic ==
    admission.action = "share" /\ admission.source # NoSource =>
        (admission.source = "public" /\ admission.winner = "public" /\ scope # "listMirror")

RetiredLookupNotReused == retired => admission.reused = NoSource

=============================================================================
