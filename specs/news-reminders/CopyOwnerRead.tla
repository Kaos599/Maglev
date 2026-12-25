----------------------- MODULE CopyOwnerRead -----------------------
EXTENDS Naturals
CONSTANT Design
\* One receipt is already live at 07:59. Its first readable snapshot can
\* arrive only after 08:00. The next receipt is known to be new.
VARIABLES minute, missed, consumed, sent, nextLive
rv == <<minute, missed, consumed, sent, nextLive>>
ReadInit == /\ minute = 479 /\ missed = "none" /\ consumed = FALSE
            /\ sent = FALSE /\ nextLive = FALSE
Unavailable == /\ consumed = FALSE /\ missed = "none"
               /\ missed' \in {"outer","receipt"}
               /\ UNCHANGED <<minute,consumed,sent,nextLive>>
Eight == /\ minute = 479 /\ minute' = 480
         /\ UNCHANGED <<missed,consumed,sent,nextLive>>
Read == /\ consumed = FALSE /\ consumed' = TRUE
        /\ sent' = (minute = 480 /\ (missed = "none" \/ Design = "catchUp" \/ (missed = "outer" /\ Design = "ignoreOuter")))
        /\ UNCHANGED <<minute,missed,nextLive>>
New == /\ consumed /\ minute = 480 /\ nextLive' = TRUE
       /\ UNCHANGED <<minute,missed,consumed,sent>>
ReadNext == Unavailable \/ Eight \/ Read \/ New \/ UNCHANGED rv
ReadSpec == ReadInit /\ [][ReadNext]_rv /\ WF_rv(Read) /\ WF_rv(Eight) /\ WF_rv(New)
NoCatchUp == missed # "none" => sent = FALSE
Recovers == <>(consumed /\ nextLive)
================================================================
