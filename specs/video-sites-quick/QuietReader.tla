---- MODULE QuietReader ----
CONSTANT Design

\* The last two are read only for a site the reader knows, and are what is shown again when the page has nothing.
UnclearProbes == {"HTTP_STATUS", "NETWORK"}
ProbeErrors == {"NOT_A_FILE", "LINK_REFUSED"} \cup UnclearProbes
ReaderErrors == {"SITE_READER_FAILED", "SITE_RESTORE_PENDING"}
Fallback == {"unknown", "SITE_NO_VIDEO", "empty", "timeout"}

VARIABLES surface, probe, reply, shown
vars == <<surface, probe, reply, shown>>

Init ==
    /\ surface \in {"add", "quick-share"}
    /\ probe \in ProbeErrors /\ reply = "waiting" /\ shown = "reading"

ProbeFallback(reason) ==
    IF surface = "add" \/ probe \in UnclearProbes THEN probe
    ELSE IF reason = "timeout" THEN "READ_TIMEOUT" ELSE "SITE_NOT_SUPPORTED"

Answer ==
    /\ reply = "waiting"
    /\ reply' \in ReaderErrors \cup Fallback
    /\ LET keepsRecovery == ~ (surface = "quick-share" /\ Design = "card-drops-recovery")
           keep == (keepsRecovery /\ reply' = "SITE_READER_FAILED" /\ Design # "drops-startup")
                \/ (keepsRecovery /\ reply' = "SITE_RESTORE_PENDING" /\ Design # "drops-restore")
                \/ (Design = "keeps-unknown" /\ reply' = "unknown")
       IN shown' = IF keep THEN reply' ELSE ProbeFallback(reply')
    /\ UNCHANGED <<surface, probe>>

Spec == Init /\ [][Answer]_vars

ReaderRecoveryVisible == reply \in ReaderErrors => shown = reply
ProbeFallbackKept == reply \in Fallback => shown = ProbeFallback(reply)
====
