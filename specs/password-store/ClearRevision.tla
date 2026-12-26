-------------------------- MODULE ClearRevision --------------------------
EXTENDS Naturals
CONSTANT Broken
VARIABLES rev, known, expected, phase, newSaved, authorized, old, readable, unlinked
vars == <<rev, known, expected, phase, newSaved, authorized, old, readable, unlinked>>
Init == /\ rev = 0 /\ known \in BOOLEAN /\ expected = {}
        /\ phase = "ready" /\ newSaved = FALSE /\ authorized = FALSE /\ old = TRUE
        /\ readable = TRUE /\ unlinked = FALSE
Review == /\ phase = "ready" /\ phase' = "unlocking"
          /\ expected' = IF known \/ Broken = "inspect" THEN {rev} ELSE {}
          /\ UNCHANGED <<rev, known, newSaved, authorized, old, readable, unlinked>>
Save == /\ phase = "unlocking" /\ ~newSaved /\ rev' = rev + 1 /\ newSaved' = TRUE
        /\ UNCHANGED <<known, expected, phase, authorized, old, readable, unlinked>>
(* Readability includes establishing the exact reviewed document identity. *)
LoseRead == /\ phase = "unlocking" /\ readable /\ readable' = FALSE
            /\ UNCHANGED <<rev, known, expected, phase, newSaved, authorized, old, unlinked>>
Valid == known /\ readable /\ rev \in expected
Clear == /\ phase = "unlocking"
         /\ LET allowed == ((rev \in expected \/ (Broken = "race" /\ expected # {}) \/
                              (Broken = "unknown" /\ expected = {})) /\
                             (readable \/ Broken = "cache") /\ Broken # "stuck")
            IN /\ phase' = IF allowed THEN "unlink" ELSE "refused"
               /\ authorized' = allowed
         /\ UNCHANGED <<rev, known, expected, newSaved, old, readable, unlinked>>
Unlink(ok) == /\ phase = "unlink" /\ unlinked' = ok
              /\ phase' = IF ok \/ Broken = "skip" THEN "done" ELSE "failed"
              /\ old' = ~(ok \/ Broken = "skip")
              /\ UNCHANGED <<rev, known, expected, newSaved, authorized, readable>>
Next == Review \/ Save \/ LoseRead \/ Clear \/ Unlink(TRUE) \/ Unlink(FALSE) \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars
NoUnreviewedDeletion == (authorized \/ unlinked) => Valid
UnknownKeepsOld == (~known \/ ~readable) => old
RequireUnlink == (phase = "done" \/ ~old) => unlinked
ValidCanClear == phase = "refused" => ~Valid
=============================================================================
