---- MODULE QuickVideoCleanup ----
CONSTANT Design
VARIABLES done, failed, retried
vars == <<done, failed, retried>>

(* One page has an unresolved whole-post job and earlier Video and Audio jobs. *)
Init == done = FALSE /\ failed = {"all", "video", "audio"} /\ retried = FALSE

VideoSucceeds ==
    /\ ~done /\ done' = TRUE
    /\ failed' = failed \ IF Design = "pictureOnly" THEN {"all", "video"} ELSE {"video"}
    /\ UNCHANGED retried

RetryAll ==
    /\ done /\ "all" \in failed
    /\ failed' = failed \ {"all"} /\ retried' = TRUE
    /\ UNCHANGED done

Next == VideoSucceeds \/ RetryAll
Spec == Init /\ [][Next]_vars

FailuresKeepTheirIntent ==
    /\ ("all" \in failed \/ retried)
    /\ "audio" \in failed
    /\ (done => "video" \notin failed)
====
