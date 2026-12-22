--------------------------- MODULE VariantProbe ---------------------------
EXTENDS Naturals, Sequences, FiniteSets
CONSTANT Design
VARIABLES ids, phase, tries, errors, result, rows, preference, picked,
          requested, downloads
probe == <<tries, errors>>
sheet == <<rows, preference, picked>>
choice == <<requested, downloads>>
vars == <<ids, phase, probe, result, sheet, choice>>

\* Valid public masters. Original indices are deliberately out of quality
\* order. Rows 0 and 1 name the same resolved child URI.
Height(i) == <<900, 1080, 480, 720, 360>>[i+1]
Uri(i) == << "high", "high", "small", "medium", "low" >>[i+1]
Best(s) == CHOOSE i \in s : \A j \in s : Height(i) >= Height(j)
Lowest(s) == CHOOSE i \in s : \A j \in s : Height(i) <= Height(j)
IndexSet(seq) == {seq[k] : k \in 1..Len(seq)}
Uris(s) == {Uri(i) : i \in s}
Remaining(s) == {i \in ids : Uri(i) \notin Uris(s)}
Retry == {"403", "404", "410"}
Stop == {"401", "429", "network", "policy", "malformed", "live", "encrypted", "other"}
Ask == 0
None == 9
Prefs == {Ask, 360, 480, 720, 1080}
Preferred(s, cap) ==
    IF cap = Ask THEN None
    ELSE LET under == {i \in s : Height(i) <= cap}
         IN IF under = {} THEN Lowest(s) ELSE Best(under)

Init == /\ ids \in {0..1, 0..2, 0..3, 0..4}
        /\ phase = "probe" /\ tries = <<IF Design = "first" THEN 0 ELSE Best(ids)>>
        /\ errors = <<>> /\ result = <<>>
        /\ rows = {} /\ preference = Ask /\ picked = None
        /\ requested = None /\ downloads = <<>>

Current == tries[Len(tries)]
Failed == {tries[k] : k \in 1..Len(errors)}
\* A child error is identified by its original row and error class.
Fail(e) ==
    /\ phase = "probe"
    /\ errors' = Append(errors, e)
    /\ LET left == IF Design = "perRow" THEN ids \ IndexSet(tries)
                   ELSE Remaining(IndexSet(tries))
           again == e \in Retry \/ (e \in Stop /\ Design = e)
       IN IF again /\ left # {} /\ (Len(tries) < 3 \/ Design = "four")
                   /\ Design # "quit"
          THEN /\ tries' = Append(tries, Best(left))
               /\ UNCHANGED <<phase, result>>
          ELSE /\ phase' = "error" /\ UNCHANGED tries
               /\ result' = IF (e \in Retry /\ Design # "last") \/ Design = "mask"
                             THEN <<tries[1], errors'[1]>> ELSE <<Current, e>>
    /\ UNCHANGED <<ids, sheet, choice>>

\* The first playable, finite, clear media playlist supplies duration.
\* Each pair is <<original row, ID exposed for that row>>.
Success(cap) ==
    /\ phase = "probe" /\ phase' = "ready"
    /\ LET keep == CASE Design = "alias" -> ids \ Failed
                     [] Design = "onlyWinner" -> {Current}
                     [] OTHER -> Remaining(Failed)
       IN /\ rows' = {<<i, IF Design = "dense" THEN Cardinality({j \in keep : j < i})
                           ELSE i>> : i \in keep}
          /\ preference' = cap
          /\ picked' = IF (Design = "winner" /\ cap # Ask) \/ (Design = "ask" /\ cap = Ask)
                       THEN Current
                       ELSE Preferred(keep, cap)
    /\ UNCHANGED <<ids, probe, result, choice>>

Select(i) == /\ <<i,i>> \in rows /\ phase = "ready" /\ phase' = "download"
             /\ requested' = i /\ downloads' = <<i>>
             /\ UNCHANGED <<ids, probe, result, sheet>>

\* Even a new per-child 403 during the explicit download must be surfaced.
Resolve(ok) ==
    /\ phase = "download" /\ phase' = IF ok THEN "saved" ELSE "downloadError"
    /\ downloads' = IF ~ok /\ Design = "switch" /\ Current # requested
                    THEN Append(downloads, Current) ELSE downloads
    /\ UNCHANGED <<ids, probe, result, sheet, requested>>

Next == (\E e \in Retry \cup Stop : Fail(e))
        \/ (\E cap \in Prefs : Success(cap))
        \/ (\E i \in ids : Select(i))
        \/ (\E ok \in BOOLEAN : Resolve(ok))
        \/ (phase \in {"error", "saved", "downloadError"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars

Advertised == IndexSet(tries) \subseteq ids
BestFirst == tries[1] = Best(ids)
Bounded == Len(tries) <= 3
Distinct == Cardinality(Uris(IndexSet(tries))) = Len(tries)
ChildOnly == \A k \in 1..(Len(tries)-1) : errors[k] \in Retry
Exhausted == phase = "error" /\ errors[Len(errors)] \in Retry =>
             Len(tries) = 3 \/ Uris(IndexSet(tries)) = Uris(ids)
Original == phase = "error" /\ errors[Len(errors)] \in Retry =>
            result = <<tries[1], errors[1]>>
Terminal == phase = "error" /\ errors[Len(errors)] \in Stop =>
            result = <<Current, errors[Len(errors)]>>
Shown == {r[1] : r \in rows}
NoAliases == Uris(Shown) \cap Uris(Failed) = {}
Complete == phase = "ready" => \A i \in ids : Uri(i) \notin Uris(Failed) => i \in Shown
StableIds == \A r \in rows : r[1] = r[2]
Quality == phase = "ready" =>
    IF preference = Ask THEN picked = None
    ELSE /\ picked \in Shown
         /\ IF \E i \in Shown : Height(i) <= preference
            THEN /\ Height(picked) <= preference
                 /\ \A i \in Shown : Height(i) <= preference => Height(i) <= Height(picked)
            ELSE \A i \in Shown : Height(picked) <= Height(i)
Explicit == requested # None => requested \in Shown /\ downloads = <<requested>>
=============================================================================
