---- MODULE Recovery ----
CONSTANT Design
VARIABLES transfer, proof, listing, link, deleted, held, attached, batch, copied
vars == <<transfer, proof, listing, link, deleted, held, attached, batch, copied>>
\* One outstanding add, one previously saved child awaiting publication.
Init == /\ transfer = "sent" /\ proof = "" /\ listing = "" /\ link = ""
        /\ deleted = "" /\ held = TRUE /\ attached = TRUE /\ batch = TRUE /\ copied = FALSE
Answer == /\ transfer = "sent"
          /\ transfer' \in {"created","found"}
          /\ proof' = IF transfer' = "created" THEN transfer' ELSE ""
          /\ UNCHANGED <<listing,link,deleted,held,attached,batch,copied>>
Relist == /\ transfer # "sent" /\ listing = "" /\ listing' = transfer
          /\ UNCHANGED <<transfer,proof,link,deleted,held,attached,batch,copied>>
Replace == /\ transfer \in {"created","found"} /\ link = "" /\ deleted = ""
           /\ transfer' = "replacement" /\ proof' = ""
           /\ listing' = IF Design = "reuse" THEN listing ELSE ""
           /\ UNCHANGED <<link,deleted,held,attached,batch,copied>>
Request == /\ listing # "" /\ link = "" /\ link' = listing
           /\ UNCHANGED <<transfer,proof,listing,deleted,held,attached,batch,copied>>
Cancel == /\ deleted = ""
          /\ (proof = transfer \/ (Design = "guess" /\ transfer \in {"sent","found"}))
          /\ deleted' = transfer
          /\ UNCHANGED <<transfer,proof,listing,link,held,attached,batch,copied>>
Fallback == /\ held /\ Design = "whole" /\ held' = FALSE
            /\ UNCHANGED <<transfer,proof,listing,link,deleted,attached,batch,copied>>
Prune == /\ attached /\ attached' = FALSE /\ batch' = (Design # "detach")
         /\ UNCHANGED <<transfer,proof,listing,link,deleted,held,copied>>
Retry == /\ batch /\ ~copied /\ copied' = TRUE
         /\ UNCHANGED <<transfer,proof,listing,link,deleted,held,attached,batch>>
Spec == Init /\ [][Answer \/ Relist \/ Replace \/ Request \/ Cancel \/ Fallback \/ Prune \/ Retry \/ UNCHANGED vars]_vars
        /\ WF_vars(Retry)
Confirmed == deleted # "" => deleted = "created"
CurrentFile == link # "" => link = transfer
Kept == held
Bound == batch
Delivered == <>copied
====
