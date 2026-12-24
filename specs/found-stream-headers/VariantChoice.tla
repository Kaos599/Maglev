------------------------- MODULE VariantChoice -------------------------
CONSTANT Design
VARIABLES caller, opt, fixed, phase, fallback, variants, links,
          quality, menu, audio, marked, sent, attempted
input == <<caller, opt, fixed>>
list == <<variants, links>>
sheet == <<quality, menu, audio, marked>>
download == <<sent, attempted>>
vars == <<input, phase, fallback, list, sheet, download>>

None == "-"
Best == "v9"
Ids == {"v1","v3","v4","v6","v7",Best}
Tracks == {"a1","a4","a5","a8","a9"}
\* a1 and a5 have the same language label but belong to different groups.
Group(v) == CASE v \in {"v1","v3"} -> {"a1","a4"}
              [] v \in {"v4",Best} -> {"a5","a8"}
              [] v = "v6" -> {"a9"}
              [] OTHER -> {}
Default(s) == CASE "a1" \in s -> "a1"
                [] "a5" \in s -> "a5"
                [] "a9" \in s -> "a9"
                [] OTHER -> None
Valid(v,a) == IF Group(v) = {} THEN a = None ELSE a \in Group(v)
Sheets == {"browserSheet","addSheet"}
Typed == {"typedM3u8","typedMpd"}
Interactive == Sheets \cup Typed
FixedCallers == {"preselectedSite","preselectedVideo","download"}
Callers == Interactive \cup FixedCallers \cup {"size","other"}

\* Every probe supplies its own listStreamQualities flag.
Flag(c) == CASE c = "browserSheet" -> Design # "omitBrowser"
             [] c = "addSheet" -> Design # "omitAdd"
             [] c = "typedM3u8" -> Design # "omitHls"
             [] c = "typedMpd" -> Design # "omitDash"
             [] OTHER -> Design = "anyCaller"
Discover == caller \in Interactive /\ opt

Init == /\ caller \in Callers /\ opt = Flag(caller)
        /\ fixed \in (IF caller \in FixedCallers THEN Ids ELSE {None})
        /\ phase = "probe" /\ fallback = FALSE
        /\ variants = {} /\ links = [v \in {} |-> {}]
        /\ quality = None /\ menu = {} /\ audio = None /\ marked = None
        /\ sent = <<>> /\ attempted = None

\* One eligible child failure represents the decision to enter VariantProbe.
\* A flag on the wrong caller must not turn a fixed request into discovery.
Failure ==
    /\ phase = "probe"
    /\ fallback' = (~fallback /\ (Discover \/ (Design = "implicit" /\ caller = "size")))
    /\ phase' = IF fallback' THEN "probe" ELSE "error"
    /\ UNCHANGED <<input, list, sheet, download>>

Reported(v) == CASE Design = "renumberAudio" /\ v = "v4" -> {"a0","a1"}
                 [] Design = "language" /\ v = "v4" -> {"a1","a8"}
                 [] OTHER -> Group(v)
\* Eligibility opens the shared sheet with a fresh, explicitly opted-in probe.
OpenSheet ==
    /\ phase = "probe" /\ caller \in Typed
    /\ caller' = "addSheet" /\ opt' = Flag("addSheet")
    /\ fallback' = IF Design = "carry" THEN fallback ELSE FALSE
    /\ UNCHANGED <<phase, fixed, list, sheet, download>>

Success ==
    /\ phase = "probe" /\ caller \notin Typed
    /\ IF Discover
       THEN /\ phase' = "sheet"
            /\ variants' = IF fallback THEN Ids \ {Best} ELSE Ids
            /\ links' = [v \in variants' |-> Reported(v)]
            /\ UNCHANGED download
       ELSE /\ phase' = IF caller \in FixedCallers THEN "resolve" ELSE "done"
            /\ sent' = IF caller \in FixedCallers THEN <<fixed, None>> ELSE <<>>
            /\ attempted' = fixed
            /\ UNCHANGED list
    /\ UNCHANGED <<input, fallback, sheet>>

\* A preference and a tap use the same group-aware selection transition.
Choose(v) ==
    /\ phase = "sheet" /\ v \in variants /\ v # quality
    /\ quality' = v
    /\ menu' = IF Design = "global" THEN Tracks ELSE links[v]
    /\ audio' = IF (audio \in menu' /\ Design # "forget") \/ (Design = "keep" /\ audio # None)
                THEN audio ELSE Default(menu')
    /\ marked' = IF Design = "silent" /\ audio # None /\ audio # audio' THEN marked ELSE audio'
    /\ UNCHANGED <<input, phase, fallback, list, download>>

Pick(a) == /\ phase = "sheet" /\ a \in menu
           /\ audio' = a /\ marked' = a
           /\ UNCHANGED <<input, phase, fallback, list, quality, menu, download>>

\* A delayed callback may carry a stale variant or track, even an unknown ID.
Submit(v,a) ==
    /\ phase = "sheet" /\ quality # None
    /\ v = quality \/ (Design = "oldQuality" /\ v \in variants /\ links[v] = menu)
    /\ ((a = audio \/ Design = "oldAudio") /\
        (IF menu = {} THEN a = None ELSE a \in menu)) \/ Design = "unchecked"
    /\ phase' = "resolve" /\ sent' = <<v,a>>
    /\ attempted' = IF Design = "dense" THEN "v0" ELSE v
    /\ UNCHANGED <<input, fallback, list, sheet>>

Resolve(ok) ==
    /\ phase = "resolve" /\ phase' = IF ok THEN "saved" ELSE "error"
    /\ attempted' = IF ~ok /\ Design = "downgrade" /\ caller \in FixedCallers /\ fixed = Best
                    THEN "v1" ELSE attempted
    /\ UNCHANGED <<input, fallback, list, sheet, sent>>

Next == Failure \/ OpenSheet \/ Success
        \/ (\E v \in Ids : Choose(v))
        \/ (\E a \in Tracks : Pick(a))
        \/ (\E v \in Ids, a \in Tracks \cup {None,"missing"} : Submit(v,a))
        \/ (\E ok \in BOOLEAN : Resolve(ok))
        \/ (phase \in {"error","saved","done"} /\ UNCHANGED vars)
Spec == Init /\ [][Next]_vars

OptIn == fallback => opt
SheetOnly == /\ opt => caller \in Interactive
             /\ variants # {} => caller \in Sheets /\ opt
ExplicitOpt == caller \in Interactive => opt
FreshProbe == [][OpenSheet => caller' = "addSheet" /\ opt' /\ ~fallback'
                 /\ variants' = {} /\ sent' = <<>>]_vars
FinalFailure == [][(Failure /\ ~Discover) => phase' = "error"]_vars
CanDiscover == [][(Failure /\ Discover /\ ~fallback) => fallback']_vars
OriginalGroups == \A v \in variants : links[v] = Group(v)
LocalMenu == menu = Group(quality)
Compatible == Valid(quality,audio)
Visible == marked = audio
Preserve == [][(\E v \in Ids : Choose(v) /\ audio \in Group(v)) => audio' = audio]_vars
Ready == phase = "sheet" /\ quality # None => ENABLED Submit(quality, audio)
Available == phase = "sheet" =>
             /\ \A v \in variants \ {quality} : ENABLED Choose(v)
             /\ \A a \in menu : ENABLED Pick(a)
Submitted == Discover /\ sent # <<>> => sent[1] \in variants /\ Valid(sent[1],sent[2])
Exact == Discover /\ sent # <<>> => sent = <<quality,marked>>
Stable == sent # <<>> => attempted = sent[1]
Fixed == caller \in FixedCallers /\ sent # <<>> => attempted = fixed
=========================================================================
