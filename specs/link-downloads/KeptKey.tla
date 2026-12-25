------------------------------ MODULE KeptKey ------------------------------
(* Which Keystore key seals a kept link (KeptLink.tla says which links are kept).

   One download waits for its lost link, whose sealed copy the store still holds.
   A new download's link must be saved meanwhile. The phone can lose the first
   key for good, or the Keystore can fail for a while; Kotlin sees the same
   thing both times: no key, while a link sealed with it is still stored.

   The copy into the store is two steps, asking for the key (CopyAsks) and then
   writing (CopyWrites), because the Keystore can start to work again between
   them. *)

CONSTANTS
  DESIGN  \* "spareKey" (KeptKey.cfg), or a rejected one: "oneKey", "newKey"

VARIABLES
  answers,  \* the Keystore works right now
  first,    \* the first key: "there", or "gone" (lost for good, or replaced)
  old,      \* the waiting download's sealed link: "sealed", "back" (given to its download)
  new,      \* the new download's link in the store: "none", or the key that sealed it: "first", "spare"
  asked,    \* what the copy was told about the first key: "idle", "key", "noKey"
  steady,   \* ghost: the Keystore has worked since the copy asked
  lost,     \* ghost: the phone itself lost the first key
  copied    \* ghost: a copy ran to its end with a working Keystore

vars == <<answers, first, old, new, asked, steady, lost, copied>>

TypeOK ==
  /\ answers \in BOOLEAN
  /\ first \in {"there", "gone"}
  /\ old \in {"sealed", "back"}
  /\ new \in {"none", "first", "spare"}
  /\ asked \in {"idle", "key", "noKey"}
  /\ steady \in BOOLEAN /\ lost \in BOOLEAN /\ copied \in BOOLEAN

Init ==
  /\ answers = TRUE /\ first = "there" /\ old = "sealed" /\ new = "none"
  /\ asked = "idle" /\ steady = FALSE /\ lost = FALSE /\ copied = FALSE

\* ---- The phone ----

KeystoreFails ==
  /\ answers /\ answers' = FALSE /\ steady' = FALSE
  /\ UNCHANGED <<first, old, new, asked, lost, copied>>

KeystoreWorks ==
  /\ ~answers /\ answers' = TRUE
  /\ UNCHANGED <<first, old, new, asked, steady, lost, copied>>

\* Only while the old link needs the key: with nothing sealed under it, a new one is made as on the first save.
KeyLost ==
  /\ first = "there" /\ old = "sealed" /\ new # "first" /\ asked = "idle"
  /\ first' = "gone" /\ lost' = TRUE
  /\ UNCHANGED <<answers, old, new, asked, steady, copied>>

\* ---- Kotlin: the copy of a new link, then the give-back of the old one ----

CopyAsks ==
  /\ new = "none" /\ asked = "idle"
  /\ asked' = IF answers /\ first = "there" THEN "key" ELSE "noKey"
  /\ steady' = answers
  /\ UNCHANGED <<answers, first, old, new, lost, copied>>

\* "oneKey" gives up and asks again later. "newKey" deletes the first key and everything sealed with it, and makes
\* another. "spareKey" leaves the first key and its link alone and seals the new link with a second key.
CopyWrites ==
  /\ asked # "idle" /\ asked' = "idle"
  /\ IF ~answers \/ (asked = "noKey" /\ DESIGN = "oneKey")
       THEN UNCHANGED <<first, new>>
       ELSE IF asked = "key"
         THEN new' = "first" /\ UNCHANGED first
         ELSE IF DESIGN = "newKey"
           THEN new' = "first" /\ first' = "gone"
           ELSE new' = "spare" /\ UNCHANGED first
  /\ copied' = (copied \/ (answers /\ steady))
  /\ UNCHANGED <<answers, old, steady, lost>>

KotlinGivesBack ==
  /\ answers /\ first = "there" /\ old = "sealed" /\ asked = "idle"
  /\ old' = "back"
  /\ UNCHANGED <<answers, first, new, asked, steady, lost, copied>>

Next == KeystoreFails \/ KeystoreWorks \/ KeyLost \/ CopyAsks \/ CopyWrites \/ KotlinGivesBack

Spec == Init /\ [][Next]_vars

\* ---- Rules ----

\* A waiting download's link is never made unreadable by Maglev: only the phone can lose its key.
OldLinkKept == old = "sealed" /\ first = "gone" => lost

\* With a working Keystore a copy saves the new link, whatever became of the first key.
NewLinkSaved == copied => new # "none"
=============================================================================
