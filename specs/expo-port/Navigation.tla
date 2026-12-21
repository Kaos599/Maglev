--------------------------- MODULE Navigation ---------------------------
(* The navigation host's state machine: a back stack of screens, the
   unavailable/onboarding/main guard, and the tab shell.

   The question worth checking is the guard: whichever screen is on top must
   belong to the mode the app is in, so a blocked launch can never end on a
   screen it was not allowed to open. Android's back button, a push, a
   replace, a dismiss-to and a deep link are the actions. *)

EXTENDS Naturals, Sequences, TLC

CONSTANTS
  Destinations,   \* every screen the registry knows, e.g. {"/", "/settings"}
  MainOnly,       \* screens that need an onboarded, working app
  OnboardingOnly  \* screens that only the first run shows

VARIABLES
  mode,   \* "main", "onboarding" or "unavailable"
  stack,  \* the back stack, oldest first; the last one is on screen
  tab     \* the visible tab in the tab shell

vars == <<mode, stack, tab>>

Tabs == {"/", "/search", "/browse"}
Modes == {"main", "onboarding", "unavailable"}

\* What the current mode may show. The guard is a filter on navigation, not
\* only a description of the stack: a blocked screen is never pushed.
Allowed ==
  CASE mode = "main" -> Destinations \ OnboardingOnly
    [] mode = "onboarding" -> Destinations \ MainOnly
    [] OTHER -> Destinations \ MainOnly

Init ==
  /\ mode = "main"
  /\ stack = <<"/">>
  /\ tab = "/"

TypeOK ==
  /\ mode \in Modes
  /\ stack \in Seq(Destinations)
  /\ Len(stack) <= 3
  /\ tab \in Tabs

\* One action per thing a person or Android does.

Push(d) ==
  /\ d \in Allowed
  /\ Len(stack) < 3
  /\ stack' = Append(stack, d)
  /\ UNCHANGED <<mode, tab>>

Replace(d) ==
  /\ d \in Allowed
  \* Always a new entry, even when d is already on top; the model keeps
  \* only destinations, so that case leaves the stack unchanged.
  /\ stack' = SubSeq(stack, 1, Len(stack) - 1) \o <<d>>
  /\ UNCHANGED <<mode, tab>>

\* The back button (or gesture): only ever removes the top screen.
Back ==
  /\ Len(stack) > 1
  /\ stack' = SubSeq(stack, 1, Len(stack) - 1)
  /\ UNCHANGED <<mode, tab>>

\* Back to the last screen d (the nearest occurrence to the top), dropping
\* everything above it; when d is not open, only the top screen is replaced.
DismissTo(d) ==
  /\ d \in Allowed
  /\ \/ \E i \in 1..Len(stack) :
          /\ stack[i] = d
          /\ \A j \in i+1..Len(stack) : stack[j] # d
          /\ stack' = SubSeq(stack, 1, i)
     \/ /\ \A i \in 1..Len(stack) : stack[i] # d
        /\ stack' = SubSeq(stack, 1, Len(stack) - 1) \o <<d>>
  /\ UNCHANGED <<mode, tab>>

SwitchTab(t) ==
  /\ t \in Tabs
  /\ tab' = t
  /\ UNCHANGED <<mode, stack>>

\* A tab root becomes the top screen: the shell follows it, so the
\* pathname, the tab and the stack agree (the host calls this SyncTab).
SyncTab(t) ==
  /\ t \in Tabs
  /\ stack[Len(stack)] = t
  /\ tab' = t
  /\ UNCHANGED <<mode, stack>>

\* The guard changes (engine resolved, onboarding finished). It resets the
\* stack to that mode's root, exactly as the router's guards do.
SetMode(m) ==
  /\ m \in Modes
  /\ mode' = m
  /\ stack' = IF m = "main" THEN <<"/">>
               ELSE IF m = "onboarding" THEN <<"/onboarding">>
               ELSE <<"/engine-error">>
  /\ UNCHANGED tab

Next ==
  \/ \E d \in Destinations : Push(d) \/ Replace(d) \/ DismissTo(d)
  \/ Back
  \/ \E t \in Tabs : SwitchTab(t) \/ SyncTab(t)
  \/ \E m \in Modes : SetMode(m)

Spec == Init /\ [][Next]_vars

\* Rules: each one is an invariant, true in every state TLC can reach.

\* There is always a screen to show.
NeverEmpty == Len(stack) > 0

\* The top screen belongs to the current mode.
ModeGuard ==
  /\ mode = "main" => stack[Len(stack)] \notin OnboardingOnly
  /\ mode = "onboarding" => stack[Len(stack)] \notin MainOnly
  /\ mode = "unavailable" => stack[Len(stack)] \notin MainOnly

=============================================================================
