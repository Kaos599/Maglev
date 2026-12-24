----------------------- MODULE CreationReceiptInventory -----------------------
\* Premiumize: one account and one provider ID. Another client can create the
\* transfer after the inventory read, and the list has no hash to compare. An
\* ID-only response can describe either creator, so it never permits a delete.
\* AllDebrid and Offcloud follow AbsentBefore.tla instead.
CONSTANT Design
VARIABLES phase, creator, seenBefore, answer, authorized, deleted
vars == <<phase, creator, seenBefore, answer, authorized, deleted>>

Init ==
    /\ phase = "inventory"
    /\ creator = "none"
    /\ seenBefore = FALSE
    /\ answer = "none"
    /\ authorized = FALSE
    /\ deleted = FALSE

ExternalAdd ==
    /\ phase \in {"inventory", "adding"}
    /\ creator = "none"
    /\ creator' = "external"
    /\ UNCHANGED <<phase, seenBefore, answer, authorized, deleted>>

ReadInventory ==
    /\ phase = "inventory"
    /\ phase' = "adding"
    /\ seenBefore' = (creator # "none")
    /\ UNCHANGED <<creator, answer, authorized, deleted>>

AddReply ==
    /\ phase = "adding"
    /\ phase' = "received"
    /\ creator' = IF creator = "none" THEN "maglev" ELSE creator
    /\ answer' \in IF creator = "none" THEN {"created", "idOnly"} ELSE {"existing", "idOnly"}
    /\ UNCHANGED <<seenBefore, authorized, deleted>>

RecordReceipt ==
    /\ phase = "received"
    /\ phase' = "cleanup"
    /\ authorized' = (answer = "created" \/ (Design = "inventoryMiss" /\ answer = "idOnly" /\ ~seenBefore))
    /\ UNCHANGED <<creator, seenBefore, answer, deleted>>

Cleanup ==
    /\ phase = "cleanup"
    /\ phase' = "done"
    /\ deleted' = authorized
    /\ UNCHANGED <<creator, seenBefore, answer, authorized>>

Next == ExternalAdd \/ ReadInventory \/ AddReply \/ RecordReceipt \/ Cleanup
Spec == Init /\ [][Next]_vars
        /\ WF_vars(ReadInventory) /\ WF_vars(AddReply) /\ WF_vars(RecordReceipt) /\ WF_vars(Cleanup)

ReceiptProvesCreation == authorized => answer = "created" /\ creator = "maglev"
NoForeignDelete == deleted => creator = "maglev"
ConfirmedCanClean == (answer = "created") ~> deleted
Settles == <>(phase = "done")
=============================================================================
