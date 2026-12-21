---- MODULE Batch ----
CONSTANT Design
VARIABLES account, owned, retained, removedBy, preference, binding, receipts, grant
vars == <<account, owned, retained, removedBy, preference, binding, receipts, grant>>
Accounts == {"A","B","unknown"}
Trees == {"card","phone"}
Roots == {"Show","Show (1)"}
Init == /\ account = "A" /\ owned \in BOOLEAN /\ retained \in BOOLEAN
        /\ removedBy = "none" /\ preference = "card" /\ binding = <<>>
        /\ receipts = {} /\ grant = TRUE
Change == /\ account' \in Accounts /\ preference' \in Trees /\ grant' \in BOOLEAN
          /\ UNCHANGED <<owned,retained,removedBy,binding,receipts>>
Remove == /\ owned /\ ~retained /\ removedBy = "none"
          /\ (account = "A" \/ Design = "unchecked")
          /\ removedBy' = account
          /\ UNCHANGED <<owned,retained,account,preference,binding,receipts,grant>>
Bind == /\ binding = <<>> /\ grant
        /\ \E actual \in Roots : \E nested \in {"Season","Season (1)"} :
             binding' = <<IF Design = "late" THEN preference ELSE "card",actual,nested>>
        /\ UNCHANGED <<owned,retained,removedBy,account,preference,receipts,grant>>
Copy == /\ binding # <<>> /\ grant
        /\ \E child \in {1,2} :
            /\ \A r \in receipts : r[1] # child
            /\ LET tree == IF Design = "default" THEN preference ELSE binding[1]
                   root == IF Design = "guess" /\ receipts # {} THEN "Show" ELSE binding[2]
                   sub == IF Design = "nested" /\ receipts # {} THEN "Season" ELSE binding[3]
               IN receipts' = receipts \cup {<<child,<<tree,root,sub>>>>}
        /\ UNCHANGED <<owned,retained,removedBy,account,preference,binding,grant>>
Restart == /\ account' = "unknown"
           /\ UNCHANGED <<owned,retained,removedBy,preference,binding,receipts,grant>>
Spec == Init /\ [][Change \/ Remove \/ Bind \/ Copy \/ Restart]_vars /\ WF_vars(Copy)
Owner == removedBy = "none" \/ (removedBy = "A" /\ owned /\ ~retained)
Admitted == binding = <<>> \/ binding[1] = "card"
Together == \A r \in receipts : r[2] = binding
Progress == (binding # <<>> /\ grant) ~> (~grant \/ ((\E r \in receipts : r[1] = 1) /\ (\E r \in receipts : r[1] = 2)))
====
