--------------------- MODULE FrameDelivery ---------------------
EXTENDS Naturals
CONSTANT DESIGN
\* One ordered channel, one delayed immutable payload. Source zero means detached.
\* Seen 3 forces an authoritative report, even when the DOM is empty.
VARIABLES route, bound, media, seen, ack, flight, shown, reset, other, source
frame == <<route,bound,media,seen,ack,flight,shown,reset,other,source>>
Declared(x) == IF x = 0 THEN {} ELSE {x}
Expected == other \cup Declared(media)
FrameInit == /\ other \in {{}, {1}}
             /\ route = 1 /\ bound = 1 /\ media = 1 /\ seen = 0 /\ source = 1
             /\ ack = 0 /\ flight = <<>> /\ shown = other /\ reset = FALSE
ScanFrame == /\ source # 0 /\ media # seen /\ flight = <<>>
             /\ seen' = media /\ flight' = <<bound,source,media>>
             /\ UNCHANGED <<route,bound,media,ack,shown,reset,other,source>>
Receive == /\ flight # <<>> /\ flight' = <<>>
           /\ IF flight[1] = route /\ (flight[2] = source \/ DESIGN = "late")
              THEN /\ shown' = (CASE DESIGN = "append" -> shown \cup Declared(flight[3])
                                 [] DESIGN = "dropShared" -> Declared(flight[3])
                                 [] OTHER -> other \cup Declared(flight[3]))
                   /\ ack' = flight[3]
              ELSE UNCHANGED <<shown,ack>>
           /\ UNCHANGED <<route,bound,media,seen,reset,other,source>>
History == /\ route < 3 /\ route' = route + 1 /\ shown' = other
           /\ UNCHANGED <<bound,media,seen,ack,flight,reset,other,source>>
ChangeMedia == /\ route # 1 /\ source # 0 /\ media # (IF route = 2 THEN 2 ELSE 1)
               /\ media' \in ({IF route = 2 THEN 2 ELSE 1, 0} \ {media})
               /\ UNCHANGED <<route,bound,seen,ack,flight,shown,reset,other,source>>
Withdraw == /\ route = 1 /\ source # 0 /\ media # 0 /\ media' = 0
            /\ UNCHANGED <<route,bound,seen,ack,flight,shown,reset,other,source>>
Rebind == /\ source # 0 /\ bound # route /\ bound' = route
          /\ seen' = IF DESIGN = "firstOnly" THEN seen ELSE IF DESIGN = "remember" THEN ack ELSE 0
          /\ UNCHANGED <<route,media,ack,flight,shown,reset,other,source>>
ScanAgain == /\ source # 0 /\ ~reset /\ bound = route
             /\ reset' = TRUE /\ shown' = other
             /\ seen' = CASE DESIGN = "mainOnly" -> seen [] DESIGN = "empty" -> 0 [] OTHER -> 3
             /\ UNCHANGED <<bound,route,media,ack,flight,other,source>>
Detach == /\ source = 1 /\ source' = 0 /\ media' = 0 /\ seen' = 0
          /\ shown' = IF DESIGN = "leak" THEN shown ELSE other
          /\ UNCHANGED <<route,bound,ack,flight,reset,other>>
Replace == /\ source = 0 /\ source' = 2 /\ media' \in {0,1,2} /\ bound' = route
           /\ UNCHANGED <<route,seen,shown,ack,flight,reset,other>>
FrameNext == ScanFrame \/ Receive \/ History \/ ChangeMedia \/ Withdraw \/ Rebind \/ ScanAgain
             \/ Detach \/ Replace \/ UNCHANGED frame
Delivery == FrameInit /\ [][FrameNext]_frame
            /\ WF_frame(ScanFrame) /\ WF_frame(Receive) /\ WF_frame(Rebind)
CanRecover == shown # Expected => (bound # route \/ seen # media \/ flight = <<route,source,media>>)
SharedKept == other \subseteq shown
Detached == source = 0 => shown = other
Visible == <>[](shown = Expected)
=============================================================================
