-------------------------- MODULE SiteAudioGuard ---------------------------
EXTENDS Naturals, FiniteSets
CONSTANT Design
VARIABLES source, sameMaster, sameHeight, languages, requested, separate, scope, tracks, result
vars == <<source, sameMaster, sameHeight, languages, requested, separate, scope, tracks, result>>

Unknown == "unknown"
TrackIds == {"a", "b", "c"}
Languages == {"en", "en-us", "fr", Unknown}

\* The reader supplies languages for the chosen source and peers. Tags here
\* are already normalized. Tracks and scope come from the chosen variant's probe.
Init == /\ source \in {"hls", "dash", "direct"}
        /\ sameMaster \in BOOLEAN
        /\ sameHeight \in BOOLEAN
        /\ languages \in {<<"en", "fr">>, <<"en", "en">>, <<"en", Unknown>>,
                         <<Unknown, Unknown>>, <<Unknown, "en", "fr">>,
                         <<"en", "en-us">>}
        /\ requested = languages[1]
        /\ separate \in BOOLEAN
        /\ scope \in SUBSET TrackIds
        /\ tracks \in [TrackIds -> Languages]
        /\ result = "pending"

Conflict == /\ source = "hls"
            /\ sameMaster /\ sameHeight
            /\ Cardinality({languages[i] : i \in DOMAIN languages} \ {Unknown}) > 1

Exact(ids) == {id \in ids : requested # Unknown /\ tracks[id] = requested}
Matches == Exact(scope)

Attempt == /\ result = "pending"
           /\ result' = IF ~Conflict \/ Design = "ignore" THEN "ordinary"
                        ELSE LET ids == IF Design = "global" THEN Exact(TrackIds) ELSE Matches
                             IN IF separate /\ Cardinality(ids) = 1
                                THEN CHOOSE id \in ids : TRUE
                                ELSE "unsupported"
           /\ UNCHANGED <<source, sameMaster, sameHeight, languages, requested, separate, scope, tracks>>

Done == /\ result # "pending" /\ UNCHANGED vars
Spec == Init /\ [][Attempt \/ Done]_vars

RespectsLanguage == Conflict /\ result # "pending" =>
    IF separate /\ Cardinality(Matches) = 1
    THEN result \in Matches
    ELSE result = "unsupported"

PreservesOrdinary == ~Conflict /\ result # "pending" => result = "ordinary"
=============================================================================
