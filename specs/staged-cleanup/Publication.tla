--------------------------- MODULE Publication ---------------------------
CONSTANT Design
Uris == {"a", "b"}
VARIABLES kind, docs, uri, owned, phase, removal, handled, committed, late, replaced,
          badDelete, badCommit, checked, retried, treeMatches
vars == <<kind, docs, uri, owned, phase, removal, handled, committed, late, replaced,
          badDelete, badCommit, checked, retried, treeMatches>>

\* A borrowed file has the same bytes but belongs to someone else.
\* "owned" is proof for this attempt's exact returned URI, not a name.
Init ==
    /\ kind \in {"created", "borrowed", "unproven"}
    /\ docs = [u \in Uris |-> IF kind = "borrowed" /\ u = "a"
                                 THEN "borrowed" ELSE "empty"]
    /\ uri = "none" /\ owned = FALSE /\ phase = "ready"
    /\ removal = "active" /\ handled = FALSE /\ committed = FALSE /\ late = FALSE /\ replaced = FALSE
    /\ badDelete = FALSE /\ badCommit = FALSE /\ checked = FALSE /\ retried = FALSE /\ treeMatches = TRUE

\* A provider rename already in flight can return after removal.
\* Its returned URI may differ from the temporary URI.
Publish ==
    /\ phase = "ready"
    /\ IF kind # "borrowed"
          THEN /\ uri' \in Uris
               /\ docs[uri'] = "empty"
               /\ docs' = [docs EXCEPT ![uri'] = "own"]
               /\ owned' = (kind = "created")
          ELSE /\ uri' = "a" /\ owned' = FALSE /\ UNCHANGED docs
    /\ phase' = "published"
    /\ late' = (removal # "active")
    /\ UNCHANGED <<kind, removal, handled, committed, badDelete, badCommit, replaced, checked, retried, treeMatches>>

FinishWorker ==
    /\ phase = "published" /\ phase' = "done"
    /\ committed' = ((removal = "active" \/ Design = "lateCommit")
                     /\ (kind # "unproven" \/ Design = "trustUnproven"))
    /\ badCommit' = (badCommit \/ (removal # "active" /\ Design = "lateCommit"))
    /\ UNCHANGED <<kind, docs, uri, owned, removal, handled, badDelete, late, replaced, checked, retried, treeMatches>>

Remove ==
    /\ removal = "active" /\ removal' \in {"delete", "keep"}
    /\ UNCHANGED <<kind, docs, uri, owned, phase, handled, committed,
                   badDelete, badCommit, late, replaced, checked, retried, treeMatches>>

\* A provider or user can replace the document at the same URI. An
\* ambiguous URI loses ownership proof and must be left alone.
Replace ==
    /\ uri \in Uris /\ docs[uri] = "own"
    /\ docs' = [docs EXCEPT ![uri] = "foreign"] /\ owned' = FALSE
    /\ replaced' = TRUE
    /\ UNCHANGED <<kind, uri, phase, removal, handled, committed, badDelete, badCommit, late, checked, retried, treeMatches>>

\* A SAF identity check and delete are separate provider calls. An automatic
\* retirement action cannot safely erase even a document checked moments ago.
Check == /\ removal = "delete" /\ owned /\ ~committed /\ ~checked /\ checked' = TRUE
         /\ UNCHANGED <<kind, docs, uri, owned, phase, removal, handled, committed,
                        late, replaced, badDelete, badCommit, retried, treeMatches>>

\* The path record can switch folders independently of the proof receipt.
SwitchTree ==
    /\ treeMatches /\ treeMatches' = FALSE
    /\ UNCHANGED <<kind, docs, uri, owned, phase, removal, handled, committed, late,
                   replaced, badDelete, badCommit, checked, retried>>

Retry ==
    /\ kind = "unproven" /\ phase = "done" /\ removal = "active" /\ treeMatches /\ ~retried
    /\ retried' = TRUE
    /\ IF Design = "duplicate" THEN docs' = [docs EXCEPT ![IF uri = "a" THEN "b" ELSE "a"] = "own"]
                                ELSE UNCHANGED docs
    /\ UNCHANGED <<kind, uri, owned, phase, removal, handled, committed, late, replaced,
                   badDelete, badCommit, checked, treeMatches>>

HandleRemoval ==
    /\ removal # "active" /\ phase = "done" /\ ~handled
    /\ LET erase == IF Design = "byName" THEN uri \in Uris
                    ELSE IF Design = "deleteOnKeep" THEN owned
                    ELSE IF Design = "checkDelete" THEN checked
                    ELSE removal = "delete" /\ owned /\ committed /\ (treeMatches \/ Design = "mixedTrees")
       IN /\ IF erase
                 THEN /\ docs' = [docs EXCEPT ![uri] = "empty"]
                      /\ badDelete' = (badDelete \/ docs[uri] # "own" \/ removal = "keep" \/ ~treeMatches)
                 ELSE /\ UNCHANGED <<docs, badDelete>>
          /\ owned' = IF erase THEN FALSE ELSE owned
    /\ handled' = TRUE
    /\ UNCHANGED <<kind, uri, phase, removal, committed, badCommit, late, replaced, checked, retried, treeMatches>>

Next == Publish \/ FinishWorker \/ Remove \/ Replace \/ Check \/ SwitchTree \/ Retry \/ HandleRemoval \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars /\ WF_vars(Publish) /\ WF_vars(FinishWorker)
        /\ WF_vars(HandleRemoval)
NoForeignOrKeptDelete == ~badDelete
NoLateCommit == ~badCommit
BorrowedPreserved == kind = "borrowed" => docs["a"] = "borrowed"
ForeignPreserved == replaced => docs[uri] = "foreign"
DeleteSettled == (handled /\ removal = "delete" /\ owned /\ committed /\ treeMatches) => docs[uri] # "own"
NoUnprovenCommit == kind = "unproven" => ~committed
NoDuplicate == kind = "unproven" => ~(docs["a"] = "own" /\ docs["b"] = "own")
RemovalSettles == (removal # "active") ~> handled
=============================================================================
