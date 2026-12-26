-------------------------- MODULE ModelCache --------------------------
EXTENDS Naturals, FiniteSets
CONSTANTS Configs, Design
VARIABLES revision, completed, completionRevision, failed, published, publishedRevision
vars == <<revision, completed, completionRevision, failed, published, publishedRevision>>
Init == /\ revision = 0 /\ completed = {} /\ completionRevision = 0
        /\ failed = FALSE /\ published = FALSE /\ publishedRevision = 0
Check(c) == /\ ~published /\ completionRevision = revision /\ c \in Configs \ completed
            /\ completed' = completed \cup {c}
            /\ completionRevision' = revision
            /\ UNCHANGED <<revision, failed, published, publishedRevision>>
Fail == /\ ~published /\ ~failed /\ failed' = TRUE
        /\ UNCHANGED <<revision, completed, completionRevision, published, publishedRevision>>
Change == /\ revision = 0 /\ revision' = 1
          /\ UNCHANGED <<completed, completionRevision, failed, published, publishedRevision>>
Publish == /\ ~published
           /\ (Design = "Missing" \/ completed = Configs)
           /\ (Design = "Stale" \/ completionRevision = revision)
           /\ (Design = "FailedWorker" \/ ~failed)
           /\ published' = TRUE /\ publishedRevision' = revision
           /\ UNCHANGED <<revision, completed, completionRevision, failed>>
\* A failed or superseded run stops without publishing. A finished run has no further tasks.
Done == /\ (failed \/ published \/ completionRevision # revision)
        /\ UNCHANGED vars
Next == \/ \E c \in Configs: Check(c)
        \/ Fail
        \/ Change
        \/ Publish
        \/ Done
Spec == Init /\ [][Next]_vars
CompleteBeforePublish == published => completed = Configs
FreshBeforePublish == published => completionRevision = publishedRevision
NoFailedPublication == published => ~failed
=============================================================================
