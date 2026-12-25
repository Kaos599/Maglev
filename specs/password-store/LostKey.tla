------------------------------ MODULE LostKey ------------------------------
(* What becomes of the key of a saved password when the screen lock goes, and what
   Android's Keystore says about it. With a new lock on, some Androids give for a
   dead key the same answer as for a failure that passes, and after an update to
   Android 12 a dead key can look like one that works. *)

CONSTANTS
  WritesDown,       \* TRUE: once Android has said plainly that the key is gone, the file says so for good
  TrustsVague,      \* TRUE: an answer that a passing failure gives too is written down as "gone for good"
  TrustsAlmost,     \* TRUE: so is the answer of Android 10 and 11 to every key file that they can't unseal
  NewKeyIfUnsure,   \* TRUE: a save makes a new key when the old one gives no clear answer
  NewKeyOn12        \* TRUE: a save makes a new key when the old one is from before Android 12 and the phone now runs it

VARIABLES
  android,   \* "8.1", "10" (and 11) or "12" (and later). The key was made before 12
  lock,      \* the phone has a screen lock
  key,       \* the key that sealed the saved password: "live", "dead" (still there, but Android threw the lock's secret
             \* away) or "deleted"
  failing,   \* "no", or what the Keystore answers while it can't read keys for a moment
  told,      \* Android has told Maglev plainly that the key is gone
  written,   \* the file says that the key is gone for good
  row,       \* what the list said last: "good" or "erased"
  added      \* the last password typed anew while the Keystore worked: "none", "saved", "refused" or "lost" (it was
             \* sealed with a dead key)

vars == <<android, lock, key, failing, told, written, row, added>>

TypeOK ==
  /\ android \in {"8.1", "10", "12"}
  /\ key \in {"live", "dead", "deleted"}
  /\ failing \in {"no", "vague", "almost"}
  /\ row \in {"good", "erased"}
  /\ added \in {"none", "saved", "refused", "lost"}
  /\ {lock, told, written} \subseteq BOOLEAN

Init ==
  /\ android \in {"8.1", "10"}
  /\ lock = TRUE
  /\ key = "live"
  /\ failing = "no"
  /\ told = FALSE
  /\ written = FALSE
  /\ row = "good"
  /\ added = "none"

\* 8.1 is the worst of the old ones: with a new lock on it says of a dead key what a Keystore that is down says. 10 and 11
\* have words of their own, but use them also for a key file that was read only in part. 12 asks for the unlock before it
\* tries to unseal a key, so an old one that is dead looks like one that works.
Answer ==
  IF failing # "no" THEN failing
  ELSE IF key = "live" THEN "works"
  ELSE IF key = "deleted" THEN "gone"
  ELSE IF android = "12" THEN "works"
  ELSE IF ~lock THEN "gone"
  ELSE IF android = "10" THEN "almost" ELSE "vague"

RemoveLock ==
  /\ lock
  /\ lock' = FALSE
  /\ key' = IF android = "12" THEN "deleted" ELSE "dead"
  /\ UNCHANGED <<android, failing, told, written, row, added>>

SetLock ==
  /\ ~lock
  /\ lock' = TRUE
  /\ UNCHANGED <<android, key, failing, told, written, row, added>>

KeystoreFails ==
  /\ failing = "no"
  /\ failing' \in IF android = "10" THEN {"vague", "almost"} ELSE {"vague"}
  /\ UNCHANGED <<android, lock, key, told, written, row, added>>

KeystoreWorksAgain ==
  /\ failing # "no"
  /\ failing' = "no"
  /\ UNCHANGED <<android, lock, key, told, written, row, added>>

\* A system update. The key moves along as it is, dead or not, and the phone restarts.
Update ==
  /\ android # "12"
  /\ android' = IF android = "8.1" THEN "10" ELSE "12"
  /\ failing' = "no"
  /\ UNCHANGED <<lock, key, told, written, row, added>>

\* The list is read. Without a lock nothing opens, so a row never says that it does. After a vague answer it may say
\* either: nothing is decided from it, and the next look asks again.
ForGood == Answer = "gone" \/ (TrustsVague /\ Answer = "vague") \/ (TrustsAlmost /\ Answer = "almost")
Look ==
  /\ told' = (told \/ Answer = "gone")
  /\ written' = (written \/ (WritesDown /\ ForGood))
  /\ row' \in IF written \/ ForGood \/ Answer = "almost" \/ ~lock THEN {"erased"}
             ELSE IF Answer = "works" THEN {"good"}
             ELSE {"good", "erased"}
  /\ UNCHANGED <<android, lock, key, failing, added>>

\* A password is typed anew. The old key stays where it is, for what it sealed. While the Keystore fails there is no new
\* key either, and the person is told to try again.
Add ==
  /\ lock
  /\ failing = "no"
  /\ added' = IF written \/ (NewKeyOn12 /\ android = "12") \/ Answer = "gone" THEN "saved"
             ELSE IF Answer = "works" THEN (IF key = "live" THEN "saved" ELSE "lost")
             ELSE IF NewKeyIfUnsure THEN "saved" ELSE "refused"
  /\ UNCHANGED <<android, lock, key, failing, told, written, row>>

Next == RemoveLock \/ SetLock \/ KeystoreFails \/ KeystoreWorksAgain \/ Update \/ Look \/ Add

Spec == Init /\ [][Next]_vars

\* What Android once called gone never looks saved again.
ErasedStays == told => row = "erased"
\* A password whose key still works is never given up.
NeverCosts == written => key # "live"
\* With a lock on and a Keystore that works, a password can always be saved.
SavesAgain == added # "refused"
\* What was just saved can be opened again.
SavedOpens == added # "lost"
=============================================================================
