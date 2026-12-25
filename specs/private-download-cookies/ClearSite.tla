------------------------------- MODULE ClearSite -------------------------------
(* You are signed in to a site in a normal tab, and in a private tab too. You open "Clear this site's data" in one of
   them. That tab's sign-in goes and no other, and the notice says what happened. Private browsing can close, and a new
   private session can begin, between your tap and each step of the clearing.

   A sign-in is kept in two places: cookies, in a jar the app reaches by the session's name, and the site's storage,
   which only the page in the tab can empty. When its session closes, that tab goes on in another one. *)

EXTENDS Naturals

CONSTANTS
  MaxOpens,   \* how many private sessions are ever opened
  DESIGN      \* "ownSession" is the design that ships; the others are rejected ones, see the README

VARIABLES
  session,    \* the private session open now, 0 when there is none
  opened,     \* private sessions ever opened, so no number comes back
  holds,      \* what still signs you in: pairs of a session and "cookies" or "storage"
  clear,      \* the one clearing: how far it is, the session of the page you saw, and what the notice said
  wrong       \* TRUE once the clearing took something from another session

vars == <<session, opened, holds, clear, wrong>>

Normal == MaxOpens + 1   \* your normal session
Private == 1..MaxOpens
Nobody == 0
Places == {"cookies", "storage"}

TypeOK ==
  /\ session \in 0..MaxOpens
  /\ opened \in 0..MaxOpens
  /\ holds \subseteq (1..Normal) \X Places
  /\ clear \in [st : {"none", "asked", "found", "storage", "said"}, of : 0..Normal, jar : 0..Normal, says : {"", "cleared", "ended"}]
  /\ wrong \in BOOLEAN

Init ==
  /\ session = 0
  /\ opened = 0
  /\ holds = {}
  /\ clear = [st |-> "none", of |-> Nobody, jar |-> Nobody, says |-> ""]
  /\ wrong = FALSE

\* What the tab you cleared in is showing now: its own session, or after that one closed whatever took its place.
TabNow == IF clear.of \in {Normal, session} THEN clear.of ELSE IF session = 0 THEN Normal ELSE session

\* The cookies go right before the storage. A page that signs you in again after that is not the clearing's doing.
YouSignIn(s) ==
  /\ clear.st \in {"none", "asked", "found"}
  /\ s = Normal \/ (s = session /\ session # 0)
  /\ holds' = holds \cup ({s} \X Places)
  /\ UNCHANGED <<session, opened, clear, wrong>>

YouOpenPrivate ==
  /\ session = 0
  /\ opened < MaxOpens
  /\ opened' = opened + 1
  /\ session' = opened + 1
  /\ UNCHANGED <<holds, clear, wrong>>

YouClosePrivate ==
  /\ session # 0
  /\ session' = 0
  /\ UNCHANGED <<opened, holds, clear, wrong>>

\* A moment after a private session closed (PrivateJar.tla, JarEmptied).
Emptied(s) ==
  /\ s # session
  /\ \E p \in Places : <<s, p>> \in holds
  /\ holds' = holds \ ({s} \X Places)
  /\ UNCHANGED <<session, opened, clear, wrong>>

YouClear(s) ==
  /\ clear.st = "none"
  /\ s = Normal \/ (s = session /\ session # 0)
  /\ clear' = [clear EXCEPT !.st = "asked", !.of = s]
  /\ UNCHANGED <<session, opened, holds, wrong>>

\* Which jar is it. A private session that is over has none, and no other one stands in for it.
FindJar ==
  /\ clear.st = "asked"
  /\ clear' = [clear EXCEPT !.st = "found",
                 !.jar = CASE DESIGN = "normalJar" -> Normal
                           [] clear.of \in {Normal, session} -> clear.of
                           [] DESIGN = "fallBack" -> Normal
                           [] OTHER -> Nobody]
  /\ UNCHANGED <<session, opened, holds, wrong>>

ClearCookies ==
  /\ clear.st = "found"
  /\ holds' = holds \ {<<clear.jar, "cookies">>}
  /\ wrong' = (wrong \/ (clear.jar # clear.of /\ <<clear.jar, "cookies">> \in holds))
  /\ clear' = IF clear.jar = Nobody
              THEN [clear EXCEPT !.st = "said", !.says = IF DESIGN = "alwaysCleared" THEN "cleared" ELSE "ended"]
              ELSE [clear EXCEPT !.st = "storage"]
  /\ UNCHANGED <<session, opened>>

\* The page in the tab empties its site's storage, only while the tab is still in the session you saw.
ClearStorage ==
  /\ clear.st = "storage"
  /\ LET go == TabNow = clear.of \/ DESIGN = "anyPage"
     IN /\ holds' = IF go THEN holds \ {<<TabNow, "storage">>} ELSE holds
        /\ wrong' = (wrong \/ (go /\ TabNow # clear.of /\ <<TabNow, "storage">> \in holds))
        /\ clear' = [clear EXCEPT !.st = "said", !.says = IF TabNow = clear.of THEN "cleared" ELSE "ended"]
  /\ UNCHANGED <<session, opened>>

Next ==
  \/ \E s \in 1..Normal : YouSignIn(s) \/ YouClear(s)
  \/ \E s \in Private : Emptied(s)
  \/ YouOpenPrivate
  \/ YouClosePrivate
  \/ FindJar
  \/ ClearCookies
  \/ ClearStorage

Spec == Init /\ [][Next]_vars

\* Rules.

\* Only the session of the page you saw loses anything.
OnlyThatSession == ~wrong

\* "Cleared this site's data" is true: that session has no sign-in left at the site.
NoticeTrue == clear.says = "cleared" => \A p \in Places : <<clear.of, p>> \notin holds

\* You are told that the private session ended only when it did.
EndedIsEnded == clear.says = "ended" => clear.of \in Private /\ clear.of # session
=============================================================================
