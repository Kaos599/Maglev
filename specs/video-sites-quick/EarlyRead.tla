-------------------------- MODULE EarlyRead --------------------------
EXTENDS Naturals
CONSTANTS Sites, MaxPerSite, DESIGN
VARIABLES page, clock, allowed, attempts, private, read, readMode, killing, starts
vars == <<page, clock, allowed, attempts, private, read, readMode, killing, starts>>
\* A provider and its increasing start number identify a holder within the window.
Idle == <<"none",0>>
Holders == Sites \X (1..(MaxPerSite+1))
TypeOK ==
  /\ page \in Sites \cup {"none"} /\ clock \in 0..2
  /\ private \in BOOLEAN /\ allowed \subseteq Sites /\ attempts \in Nat
  /\ read \in Holders \cup {Idle} /\ readMode \in {"off","auto"}
  /\ killing \subseteq Holders /\ starts \in [Sites -> Nat]

NoReadInPrivate == read # Idle => ~private
NoAccountForEarly == read # Idle => readMode = "off"
CancelOnLeave == read # Idle => read[1] = page
CapPerSite == \A s \in Sites : starts[s] <= MaxPerSite
Consent == read # Idle => read[1] \in allowed
OncePerVisit == attempts <= 1
Delay == read # Idle => clock = 2
Cancelled == \A h \in Holders : (h \in killing) ~> (h \notin killing)
OldStopIsolated == [][(killing' \subseteq killing /\ killing' # killing) => read' = read]_vars

Init ==
  /\ page = "none" /\ allowed \in SUBSET Sites /\ attempts = 0
  /\ clock = 0 /\ private = FALSE /\ read = Idle /\ readMode = "off"
  /\ killing = {} /\ starts = [s \in Sites |-> 0]

\* Outstanding cancellations never block a new visit, including a private one.
YouOpen(s) ==
  /\ page = "none" /\ page' = s /\ clock' = 0
  /\ private' \in BOOLEAN /\ attempts' = 0
  /\ UNCHANGED <<allowed, read, readMode, killing, starts>>

TwoSecondsPass ==
  /\ page # "none" /\ clock < 2 /\ clock' = clock + 1
  /\ UNCHANGED <<page, allowed, attempts, private, read, readMode, killing, starts>>

StartRead ==
  /\ page # "none" /\ read = Idle
  /\ clock = 2 /\ (attempts = 0 \/ DESIGN = "repeat")
  /\ (page \in allowed \/ DESIGN = "noConsent" \/ (DESIGN = "foreign" /\ allowed # {}))
  /\ attempts' = attempts + 1
  /\ (DESIGN = "privateReads" \/ ~private)
  /\ (DESIGN = "noCap" \/ starts[page] < MaxPerSite)
  /\ starts' = [starts EXCEPT ![page] = @ + 1]
  /\ read' = <<page,starts'[page]>>
  /\ readMode' = IF DESIGN = "accountRead" THEN "auto" ELSE "off"
  /\ UNCHANGED <<page, clock, allowed, private, killing>>

YouLeave ==
  /\ page # "none" /\ page' = "none" /\ clock' = 0 /\ private' = FALSE
  /\ IF read # Idle /\ DESIGN # "noCancel"
     THEN /\ killing' = killing \cup {read} /\ read' = Idle
     ELSE UNCHANGED <<killing,read>>
  /\ UNCHANGED <<attempts,allowed,readMode,starts>>

KillLands(h) ==
  /\ h \in killing /\ killing' = killing \ {h}
  /\ read' = IF DESIGN = "wrongKill" THEN Idle ELSE read
  /\ UNCHANGED <<page,clock,allowed,attempts,private,readMode,starts>>

ReadAnswers ==
  /\ read # Idle /\ read' = Idle
  /\ UNCHANGED <<page,clock,allowed,attempts,private,readMode,killing,starts>>

Next == (\E s \in Sites : YouOpen(s)) \/ TwoSecondsPass \/ StartRead
        \/ YouLeave \/ (\E h \in Holders : KillLands(h)) \/ ReadAnswers
\* One delayed report across two page resets, and cancellation before or during a redirect.
VARIABLES epoch, queued, delivered, hop, stopped, late
io == <<epoch,queued,delivered,hop,stopped,late>>
TransportInit == /\ epoch = 1 /\ queued = 0 /\ delivered = 0
                 /\ hop = 0 /\ stopped = FALSE /\ late = FALSE
Report == /\ queued = 0 /\ queued' = epoch /\ UNCHANGED <<epoch,delivered,hop,stopped,late>>
Navigate == /\ epoch < 3 /\ epoch' = epoch+1 /\ delivered' = 0
            /\ UNCHANGED <<queued,hop,stopped,late>>
Deliver == /\ queued # 0 /\ queued' = 0
           /\ delivered' = IF queued = epoch \/ DESIGN = "stale" THEN queued ELSE delivered
           /\ UNCHANGED <<epoch,hop,stopped,late>>
Request == /\ hop < 2 /\ (~stopped \/ (DESIGN = "follow" /\ hop = 1))
           /\ hop' = hop+1 /\ late' = stopped
           /\ UNCHANGED <<epoch,queued,delivered,stopped>>
Stop == /\ stopped' = TRUE /\ UNCHANGED <<epoch,queued,delivered,hop,late>>
allVars == <<vars,io>>
Spec == Init /\ TransportInit /\ [][Next /\ UNCHANGED io]_allVars
        /\ (\A h \in Holders : WF_vars(KillLands(h)))
Transport == Init /\ allowed = {} /\ TransportInit
             /\ [][(Report \/ Navigate \/ Deliver \/ Request \/ Stop) /\ UNCHANGED vars]_allVars
CurrentFrame == delivered \in {0,epoch}
NoLaterHop == ~late
=============================================================================
