---------------------------- MODULE PasswordKeys ----------------------------
(* The Keystore key, the phone's screen lock and Maglev's own unlock, with one
   saved password. Somebody else may be holding the phone. *)

CONSTANTS
  OwnPrompt,         \* TRUE: Maglev asks for the fingerprint or screen lock itself before it opens anything
  SessionShows,      \* TRUE: the 5 minutes for filling also open the entry page
  SessionElsewhere,  \* TRUE: the 5 minutes for filling also fill in on another address than the saved one
  NewKeyAfterLoss    \* TRUE: a save after the key was lost makes a new key

VARIABLES
  lock,      \* the phone has a screen lock
  key,       \* the private key: "none", "live" or "dead" (Android erased it with the screen lock)
  kept,      \* the saved password: "none", "live" (the key opens it) or "dead" (lost)
  holder,    \* who holds the phone: "owner" or "other"
  fresh,     \* the person proved who they are in the last 5 minutes, so Android lets the key work.
             \* Unlocking the phone counts for Android
  session,   \* Maglev's own 5 minutes for filling
  shown,     \* who last got to read the password: "nobody", "owner" or "other"
  filled,    \* the last fill: "no", "asked" (after Maglev's prompt) or "unasked"
  deadSave   \* a save went to a key that can't open it any more

vars == <<lock, key, kept, holder, fresh, session, shown, filled, deadSave>>

TypeOK ==
  /\ key \in {"none", "live", "dead"}
  /\ kept \in {"none", "live", "dead"}
  /\ holder \in {"owner", "other"}
  /\ shown \in {"nobody", "owner", "other"}
  /\ filled \in {"no", "asked", "unasked"}
  /\ {lock, fresh, session, deadSave} \subseteq BOOLEAN

Init ==
  /\ lock = FALSE
  /\ key = "none"
  /\ kept = "none"
  /\ holder = "owner"
  /\ fresh = FALSE
  /\ session = FALSE
  /\ shown = "nobody"
  /\ filled = "no"
  /\ deadSave = FALSE

SetLock ==
  /\ ~lock
  /\ lock' = TRUE
  /\ UNCHANGED <<key, kept, holder, fresh, session, shown, filled, deadSave>>

\* Android erases the key for good. Turning the lock on again doesn't bring it back.
RemoveLock ==
  /\ lock
  /\ holder = "owner"
  /\ lock' = FALSE
  /\ key' = IF key = "live" THEN "dead" ELSE key
  /\ kept' = IF kept = "live" THEN "dead" ELSE kept
  /\ fresh' = FALSE
  /\ session' = FALSE
  /\ UNCHANGED <<holder, shown, filled, deadSave>>

UnlockPhone ==
  /\ lock
  /\ holder = "owner"
  /\ fresh' = TRUE
  /\ UNCHANGED <<lock, key, kept, holder, session, shown, filled, deadSave>>

\* Saving seals with the public half, so nobody is asked. Without a screen lock there is no saving.
KeyForSave == IF key = "live" \/ (key = "dead" /\ ~NewKeyAfterLoss) THEN key ELSE "live"
Save ==
  /\ lock
  /\ key' = KeyForSave
  /\ kept' = KeyForSave
  /\ deadSave' = (deadSave \/ KeyForSave = "dead")
  /\ UNCHANGED <<lock, holder, fresh, session, shown, filled>>

ChangeHands ==
  /\ holder' = IF holder = "owner" THEN "other" ELSE "owner"
  /\ UNCHANGED <<lock, key, kept, fresh, session, shown, filled, deadSave>>

\* Maglev's prompt before the first fill. Only the owner passes it.
AskToFill ==
  /\ kept = "live"
  /\ holder = "owner"
  /\ ~session
  /\ session' = TRUE
  /\ fresh' = TRUE
  /\ UNCHANGED <<lock, key, kept, holder, shown, filled, deadSave>>

Fill ==
  /\ kept = "live"
  /\ IF OwnPrompt THEN session ELSE fresh
  /\ filled' = IF session THEN "asked" ELSE "unasked"
  /\ UNCHANGED <<lock, key, kept, holder, fresh, session, shown, deadSave>>

\* Show, copy, edit, delete and export. With OwnPrompt each one asks, and only the owner passes.
Show ==
  /\ kept = "live"
  /\ IF OwnPrompt THEN holder = "owner" \/ (SessionShows /\ session) ELSE fresh
  /\ shown' = holder
  /\ UNCHANGED <<lock, key, kept, holder, fresh, session, filled, deadSave>>

\* After the question with both addresses. The page there may belong to whoever holds the phone, and a page can read what
\* is filled in: that is as good as Show.
FillElsewhere ==
  /\ kept = "live"
  /\ IF OwnPrompt THEN holder = "owner" \/ (SessionElsewhere /\ session) ELSE fresh
  /\ shown' = holder
  /\ UNCHANGED <<lock, key, kept, holder, fresh, session, filled, deadSave>>

FiveMinutes ==
  /\ fresh \/ session
  /\ fresh' = FALSE
  /\ session' = FALSE
  /\ UNCHANGED <<lock, key, kept, holder, shown, filled, deadSave>>

CloseMaglev ==
  /\ session
  /\ session' = FALSE
  /\ UNCHANGED <<lock, key, kept, holder, fresh, shown, filled, deadSave>>

Next ==
  \/ SetLock \/ RemoveLock \/ UnlockPhone \/ Save \/ ChangeHands
  \/ AskToFill \/ Fill \/ FillElsewhere \/ Show \/ FiveMinutes \/ CloseMaglev

Spec == Init /\ [][Next]_vars

\* Nobody but the owner sees, copies, changes, deletes or exports a password, or puts it in a page of another address.
ShowAsks == shown # "other"
\* Nothing is filled before Maglev itself asked. Unlocking the phone is not enough.
FillAsks == filled # "unasked"
\* A password that was just saved can be opened again.
SavedOpens == ~deadSave
\* A row that says it can be opened has a working key and a screen lock.
KeyAlive == kept = "live" => (key = "live" /\ lock)
=============================================================================
