------------------------------ MODULE LostKey ------------------------------
(* What becomes of the key of a saved password when the screen lock goes, and what
   Android's Keystore says about it. With a new lock on, some Androids give for a
   dead key the same answer as for a failure that passes. *)

CONSTANTS
  WritesDown,      \* TRUE: once Android has said plainly that the key is gone, the file says so for good
  TrustsVague,     \* TRUE: an answer that a passing failure gives too is written down as "gone for good"
  NewKeyIfUnsure   \* TRUE: a save makes a new key when the old one gives no clear answer

VARIABLES
  lock,      \* the phone has a screen lock
  key,       \* the key that sealed the saved password: "live" or "dead" (Android gave it up with a screen lock)
  failing,   \* the Keystore can't read keys for a moment
  told,      \* Android has told Maglev plainly that the key is gone
  written,   \* the file says that the key is gone for good
  row,       \* what the list said last: "good" or "erased"
  added      \* the last password typed anew while the Keystore worked: "none", "saved" or "refused"

vars == <<lock, key, failing, told, written, row, added>>

TypeOK ==
  /\ key \in {"live", "dead"}
  /\ row \in {"good", "erased"}
  /\ added \in {"none", "saved", "refused"}
  /\ {lock, failing, told, written} \subseteq BOOLEAN

Init ==
  /\ lock = TRUE
  /\ key = "live"
  /\ failing = FALSE
  /\ told = FALSE
  /\ written = FALSE
  /\ row = "good"
  /\ added = "none"

\* The worst Android there is: it is plain about a dead key only while the phone has no lock.
Answer ==
  IF failing THEN "vague"
  ELSE IF key = "live" THEN "works"
  ELSE IF lock THEN "vague" ELSE "gone"

RemoveLock ==
  /\ lock
  /\ lock' = FALSE
  /\ key' = "dead"
  /\ UNCHANGED <<failing, told, written, row, added>>

SetLock ==
  /\ ~lock
  /\ lock' = TRUE
  /\ UNCHANGED <<key, failing, told, written, row, added>>

KeystoreFails ==
  /\ ~failing
  /\ failing' = TRUE
  /\ UNCHANGED <<lock, key, told, written, row, added>>

KeystoreWorksAgain ==
  /\ failing
  /\ failing' = FALSE
  /\ UNCHANGED <<lock, key, told, written, row, added>>

\* The list is read. Without a lock nothing opens, so a row never says that it does. After a vague answer it may say
\* either: nothing is decided from it, and the next look asks again.
Gone == Answer = "gone" \/ (TrustsVague /\ Answer = "vague")
Look ==
  /\ told' = (told \/ Answer = "gone")
  /\ written' = (written \/ (WritesDown /\ Gone))
  /\ row' \in IF written \/ Gone \/ ~lock THEN {"erased"}
             ELSE IF Answer = "works" THEN {"good"}
             ELSE {"good", "erased"}
  /\ UNCHANGED <<lock, key, failing, added>>

\* A password is typed anew. The old key stays where it is, for what it sealed. While the Keystore fails there is no new
\* key either, and the person is told to try again.
Add ==
  /\ lock
  /\ ~failing
  /\ added' = IF Answer = "vague" /\ ~written /\ ~NewKeyIfUnsure THEN "refused" ELSE "saved"
  /\ UNCHANGED <<lock, key, failing, told, written, row>>

Next == RemoveLock \/ SetLock \/ KeystoreFails \/ KeystoreWorksAgain \/ Look \/ Add

Spec == Init /\ [][Next]_vars

\* What Android once called gone never looks saved again.
ErasedStays == told => row = "erased"
\* A password whose key still works is never given up.
NeverCosts == written => key = "dead"
\* With a lock on and a Keystore that works, a password can always be saved.
SavesAgain == added # "refused"
=============================================================================
