-------------------------- MODULE ClearRevision --------------------------
(* Two ways to remove the whole store. "clear" removes what was reviewed.
   "delete" is a separate action for a store that nobody can review, because
   its key is gone or its file is damaged. Both decide on a new read, under
   the lock that also deletes.
   store: "ok" opens, "busy" may open in a moment, "dead" never opens again. *)
EXTENDS Naturals
CONSTANT Broken
VARIABLES rev, known, expected, phase, newSaved, authorized, old, store, unlinked, asked
vars == <<rev, known, expected, phase, newSaved, authorized, old, store, unlinked, asked>>
Init == /\ store \in {"ok", "busy", "dead"}
        /\ known \in {k \in BOOLEAN : k => store = "ok"}
        /\ rev = 0 /\ expected = {}
        /\ phase = "ready" /\ newSaved = FALSE /\ authorized = FALSE /\ old = TRUE
        /\ unlinked = FALSE /\ asked = "none"
Review == /\ phase = "ready" /\ phase' = "unlocking" /\ asked' = "clear"
          /\ expected' = IF known \/ Broken = "inspect" THEN {rev} ELSE {}
          /\ UNCHANGED <<rev, known, newSaved, authorized, old, store, unlinked>>
(* The page can show an old answer, so asking proves nothing about the store. *)
AskDelete == /\ phase = "ready" /\ phase' = "unlocking" /\ asked' = "delete"
             /\ UNCHANGED <<rev, known, expected, newSaved, authorized, old, store, unlinked>>
Save == /\ phase = "unlocking" /\ store = "ok" /\ ~newSaved /\ rev' = rev + 1 /\ newSaved' = TRUE
        /\ UNCHANGED <<known, expected, phase, authorized, old, store, unlinked, asked>>
(* Readability includes establishing the exact reviewed document identity.
   A key that is gone and a damaged file don't come back. *)
StoreChanges == /\ phase = "unlocking" /\ store # "dead"
                /\ store' \in {"ok", "busy", "dead"} \ {store}
                /\ UNCHANGED <<rev, known, expected, phase, newSaved, authorized, old, unlinked, asked>>
Reviewed == known /\ store = "ok" /\ rev \in expected
Valid == IF asked = "delete" THEN store = "dead" ELSE Reviewed
ClearAllowed == /\ \/ rev \in expected
                   \/ Broken = "race" /\ expected # {}
                   \/ Broken = "unknown" /\ expected = {}
                /\ store = "ok" \/ Broken = "cache"
                /\ Broken # "stuck"
DeleteAllowed == \/ store = "dead" /\ Broken # "stranded"
                 \/ store = "busy" /\ Broken = "passing"
                 \/ store = "ok" /\ Broken = "page"
Decide == /\ phase = "unlocking"
          /\ authorized' = IF asked = "delete" THEN DeleteAllowed ELSE ClearAllowed
          /\ phase' = IF authorized' THEN "unlink" ELSE "refused"
          /\ UNCHANGED <<rev, known, expected, newSaved, old, store, unlinked, asked>>
Unlink(ok) == /\ phase = "unlink" /\ unlinked' = ok
              /\ phase' = IF ok \/ Broken = "skip" THEN "done" ELSE "failed"
              /\ old' = ~(ok \/ Broken = "skip")
              /\ UNCHANGED <<rev, known, expected, newSaved, authorized, store, asked>>
Next == Review \/ AskDelete \/ Save \/ StoreChanges \/ Decide \/ Unlink(TRUE) \/ Unlink(FALSE) \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
NoUnreviewedDeletion == (authorized \/ unlinked) => Valid
UnknownKeepsOld == (asked # "delete" /\ (~known \/ store # "ok")) => old
UnreadableOnlyByDelete == (store # "ok" /\ (unlinked \/ ~old)) => (asked = "delete" /\ store = "dead")
RequireUnlink == (phase = "done" \/ ~old) => unlinked
ValidCanClear == phase = "refused" => ~Valid
=============================================================================
