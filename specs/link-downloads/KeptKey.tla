------------------------------ MODULE KeptKey ------------------------------
(* Which Keystore key seals a kept link (KeptLink.tla says which links are kept).

   A download waits for its lost link, whose sealed copy the store still holds.
   A new download's link must be saved meanwhile. The phone can lose a key for
   good, or the Keystore can fail for a while; Kotlin sees the same thing both
   times: no key, while a link sealed with it is still stored. After the next
   start the new download can wait the same way, with its link under its own
   key, and that key can be lost too.

   The copy into the store asks for one key after another (CopyAsks, CopyTries)
   and then writes (CopyWrites). These are separate steps, because the Keystore
   can start to work again between them.

   The phone loses at most two keys here, so three are enough. The code has no
   such bound on losses; it stops asking at MOST_KEYS. *)
EXTENDS Naturals, FiniteSets

CONSTANTS
  DESIGN  \* "nextKey" (KeptKey.cfg), or a rejected one: "twoKeys", "oneKey", "newKey"

Keys == 1..3
\* The last key a copy asks for.
Last == CASE DESIGN = "nextKey" -> 3 [] DESIGN = "twoKeys" -> 2 [] OTHER -> 1

VARIABLES
  answers,   \* the Keystore works right now
  gone,      \* the keys the phone lost for good
  replaced,  \* the keys Maglev deleted while a waiting download's link needed them
  waits,     \* the keys that waiting downloads' links are sealed with
  new,       \* the key that sealed the new download's link, or 0 while it isn't saved
  at,        \* the key the copy asks for, or 0 with no copy running
  got,       \* what the copy was told about it: "no" answer yet, "key", "reset" (it will be replaced)
  steady,    \* ghost: the Keystore has worked since the copy began
  copied     \* ghost: a copy ran to its end with a working Keystore

vars == <<answers, gone, replaced, waits, new, at, got, steady, copied>>

TypeOK ==
  /\ answers \in BOOLEAN /\ steady \in BOOLEAN /\ copied \in BOOLEAN
  /\ gone \subseteq Keys /\ replaced \subseteq Keys /\ waits \subseteq Keys
  /\ new \in 0..3 /\ at \in 0..3
  /\ got \in {"no", "key", "reset"}

Init ==
  /\ answers = TRUE /\ gone = {} /\ replaced = {} /\ waits = {1} /\ new = 0
  /\ at = 0 /\ got = "no" /\ steady = FALSE /\ copied = FALSE

\* ---- The phone ----

KeystoreFails ==
  /\ answers /\ answers' = FALSE /\ steady' = FALSE
  /\ UNCHANGED <<gone, replaced, waits, new, at, got, copied>>

KeystoreWorks ==
  /\ ~answers /\ answers' = TRUE
  /\ UNCHANGED <<gone, replaced, waits, new, at, got, steady, copied>>

\* Only while a waiting link needs the key: with nothing sealed under it, a new one is made as on the first save.
KeyLost ==
  /\ at = 0 /\ Cardinality(gone) < 2
  /\ \E k \in waits \ gone : k # new /\ gone' = gone \cup {k}
  /\ UNCHANGED <<answers, replaced, waits, new, at, got, steady, copied>>

\* Maglev starts again and the new download's link doesn't open, so that download waits too. Another one is added.
Restart ==
  /\ new # 0 /\ at = 0
  /\ waits' = waits \cup {new} /\ new' = 0 /\ copied' = FALSE
  /\ UNCHANGED <<answers, gone, replaced, at, got, steady>>

\* ---- Kotlin: the copy of a new link, and the give-back of an old one ----

CopyAsks ==
  /\ new = 0 /\ at = 0
  /\ at' = 1 /\ got' = "no" /\ steady' = answers
  /\ UNCHANGED <<answers, gone, replaced, waits, new, copied>>

\* A key that can't be read is left alone and the next one is asked for. After the last one the copy gives up and is
\* tried again later. "newKey" replaces the first key instead.
CopyTries ==
  /\ at # 0 /\ got = "no"
  /\ IF answers /\ at \notin gone
       THEN got' = "key" /\ UNCHANGED <<at, copied>>
       ELSE IF DESIGN = "newKey"
         THEN got' = "reset" /\ UNCHANGED <<at, copied>>
         ELSE IF at < Last
           THEN at' = at + 1 /\ UNCHANGED <<got, copied>>
           ELSE at' = 0 /\ copied' = (copied \/ (answers /\ steady)) /\ UNCHANGED got
  /\ UNCHANGED <<answers, gone, replaced, waits, new, steady>>

CopyWrites ==
  /\ at # 0 /\ got # "no"
  /\ new' = IF answers THEN at ELSE new
  /\ IF answers /\ got = "reset"
       THEN replaced' = replaced \cup (waits \cap ({at} \ gone)) /\ gone' = gone \ {at}
       ELSE UNCHANGED <<gone, replaced>>
  /\ at' = 0 /\ got' = "no"
  /\ copied' = (copied \/ (answers /\ steady))
  /\ UNCHANGED <<answers, waits, steady>>

KotlinGivesBack ==
  /\ answers /\ at = 0
  /\ \E k \in waits \ (gone \cup replaced) : waits' = waits \ {k}
  /\ UNCHANGED <<answers, gone, replaced, new, at, got, steady, copied>>

Next ==
  \/ KeystoreFails \/ KeystoreWorks \/ KeyLost \/ Restart
  \/ CopyAsks \/ CopyTries \/ CopyWrites \/ KotlinGivesBack

Spec == Init /\ [][Next]_vars

\* ---- Rules ----

\* A waiting download's link is never made unreadable by Maglev: only the phone can lose its key.
OldLinkKept == waits \cap replaced = {}

\* With a working Keystore a copy saves the new link, whatever became of the keys before it.
NewLinkSaved == copied => new # 0
=============================================================================
