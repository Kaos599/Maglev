------------------------- MODULE SelectedFileSharing -------------------------
EXTENDS Naturals, FiniteSets, Sequences
CONSTANT DESIGN

Files == {"a", "b"}
Choices == {<<>>, <<"a">>, <<"a","b">>, <<"a","a">>, <<"a","job">>}
Status == {"ready", "incomplete", "skipped", "moving", "missing", "unreadable", "changed"}

VARIABLES
  selected,  \* rows marked in memory on the torrent or Transfers screen
  request,   \* selection at the first tap, including the expected file identities
  phase,     \* selecting, checking, failed, chooser or returned
  fresh,     \* native status at validation, relative to the expected identity
  pending,   \* calls admitted by taps during this attempt
  opened,    \* chooser launches for this attempt
  grants     \* files handed to Android with temporary read access

vars == <<selected, request, phase, fresh, pending, opened, grants>>
Items == {request[i] : i \in DOMAIN request}
Targets == Items \cap Files

TypeOK ==
  /\ selected \in Choices /\ request \in Choices
  /\ phase \in {"selecting", "checking", "failed", "chooser", "returned"}
  /\ fresh \in [Files -> Status]
  /\ pending \in 0..2 /\ opened \in 0..2
  /\ grants \subseteq Files

Init ==
  /\ selected \in Choices
  /\ request = <<>> /\ phase = "selecting"
  /\ fresh = [f \in Files |-> "ready"]
  /\ pending = 0 /\ opened = 0 /\ grants = {}

\* app/torrent/[id].tsx and app/(tabs)/index.tsx keep the whole selection.
YouShare ==
  /\ phase \in {"selecting", "failed", "returned"}
  /\ request' = selected
  /\ LET mixed == "job" \in {selected[i] : i \in DOMAIN selected}
         block == mixed /\ DESIGN # "IgnoreMixed"
     IN /\ phase' = IF block THEN "failed" ELSE "checking"
        /\ pending' = IF block THEN 0 ELSE 1
  /\ opened' = 0 /\ grants' = {}
  /\ UNCHANGED <<selected, fresh>>

YouTapAgain ==
  /\ phase = "checking" /\ pending = 1
  /\ pending' = IF DESIGN = "DoubleTap" THEN 2 ELSE pending
  /\ UNCHANGED <<selected, request, phase, fresh, opened, grants>>

\* EngineHost.kt resolves the expected names or paths and lengths again.
\* FileActions.kt can fail to launch even when every file is ready.
CheckAndLaunch(snapshot, canOpen) ==
  /\ phase = "checking"
  /\ fresh' = snapshot
  /\ LET resolved == {f \in Targets : snapshot[f] = "ready" \/
                           (DESIGN = "SkipProgress" /\ snapshot[f] = "incomplete") \/
                           (DESIGN = "TrustSlot" /\ snapshot[f] = "changed")}
         allowed == canOpen /\ resolved # {} /\ Cardinality(Items) = Len(request)
                    /\ (resolved = Targets \/ DESIGN = "DropBlocked")
     IN /\ phase' = IF allowed THEN "chooser" ELSE "failed"
        /\ grants' = IF allowed THEN resolved ELSE {}
        /\ opened' = IF allowed THEN pending ELSE 0
  /\ pending' = 0
  /\ UNCHANGED <<selected, request>>

\* Android can return without a recipient. There is no delivery receipt.
YouCancel ==
  /\ phase = "chooser"
  /\ phase' = "returned"
  /\ selected' = IF DESIGN = "ClearOnCancel" THEN <<>> ELSE selected
  /\ UNCHANGED <<request, fresh, pending, opened, grants>>

YouChangeSelection ==
  /\ phase \in {"failed", "returned"}
  /\ selected' \in Choices
  /\ phase' = "selecting" /\ request' = <<>>
  /\ grants' = {} /\ opened' = 0
  /\ UNCHANGED <<fresh, pending>>

Next ==
  \/ YouShare \/ YouTapAgain \/ YouCancel \/ YouChangeSelection
  \/ \E snapshot \in [Files -> Status], canOpen \in BOOLEAN :
        CheckAndLaunch(snapshot, canOpen)

Spec == Init /\ [][Next]_vars

\* A job or torrent row in Transfers blocks the entire request.
SupportedOnly == opened > 0 => Items \subseteq Files
\* Every selected file gets one grant, or none do.
WholeSelection ==
  IF opened = 0 THEN grants = {}
  ELSE grants # {} /\ grants = Items /\ Cardinality(grants) = Len(request)
\* A different file occupying the same slot cannot be shared.
FreshIdentity == \A f \in grants : fresh[f] # "changed"
\* Even an unchanged file must still be finished and readable.
ReadyOnly == \A f \in grants : fresh[f] = "ready"
\* Repeated taps during a request open at most one chooser.
OneChooser == opened <= 1
\* A failure or cancellation preserves the selection for the next Share tap.
CanRetry == phase \in {"failed", "returned"} => selected = request
=============================================================================
