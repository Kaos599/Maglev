--------------------------- MODULE AutoAudio ---------------------------
EXTENDS Naturals, Sequences
CONSTANT Design
VARIABLES kind, tracks, group, result
vars == <<kind, tracks, group, result>>

\* VideoStreams.selection has picked a variant with separate audio.
\* Older HLS probes and DASH share the whole list. Only current HLS
\* variants declare a group, which can have no remaining match.
Init == /\ kind \in {"hls", "legacy", "dash"}
        /\ tracks \in {<<"low", "high">>, <<"high", "low">>, <<"low">>}
        /\ group \in {{"low"}, {"high"}, {}, {"high", "low"}}
        /\ result = "pending"

Choose == /\ result = "pending"
          /\ LET eligible == IF kind = "hls" /\ Design = "group"
                             THEN SelectSeq(tracks, LAMBDA id : id \in group)
                             ELSE tracks
             IN result' = IF eligible = <<>> THEN "refused" ELSE Head(eligible)
          /\ UNCHANGED <<kind, tracks, group>>

Spec == Init /\ [][Choose \/ (result # "pending" /\ UNCHANGED vars)]_vars

Allowed == {i \in DOMAIN tracks : kind # "hls" \/ tracks[i] \in group}
FirstEligible == result # "pending" =>
    IF Allowed = {} THEN result = "refused"
    ELSE \E i \in Allowed : result = tracks[i] /\ (\A j \in Allowed : i <= j)
=============================================================================
