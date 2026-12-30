-------------------------- MODULE TabThumbnails --------------------------
EXTENDS Naturals
CONSTANT DESIGN
VARIABLES tab, page, private, asked, kept
vars == <<tab, page, private, asked, kept>>

\* asked and kept hold the page they belong to. 0 is none.
Init == /\ tab = "front" /\ page = 1 /\ private \in BOOLEAN /\ asked = 0 /\ kept = 0
Drawable == tab # "ended"

\* The overview opens over the tab in front and waits for WebView's next frame.
Ask == /\ tab = "front" /\ Drawable /\ asked = 0 /\ asked' = page /\ UNCHANGED <<tab, page, private, kept>>
Frame == /\ asked # 0 /\ asked' = 0 /\ kept' = asked /\ UNCHANGED <<tab, page, private>>
\* Another tab comes to the front. This one is drawn and paused in one step.
Leave == /\ tab = "front" /\ tab' = "hidden" /\ asked' = 0
         /\ kept' = IF Drawable THEN page ELSE kept
         /\ UNCHANGED <<page, private>>
\* A page that came after its tab was hidden is drawn there.
Settle == /\ tab = "hidden" /\ Drawable /\ kept = 0 /\ kept' = page
          /\ UNCHANGED <<tab, page, private, asked>>
Return == /\ tab = "hidden" /\ tab' = "front" /\ UNCHANGED <<page, private, asked, kept>>
Navigate == /\ tab \in {"front", "hidden"} /\ page < 3 /\ page' = page + 1
            /\ asked' = IF DESIGN = "late" THEN asked ELSE 0
            /\ kept' = IF DESIGN = "retained" THEN kept ELSE 0
            /\ UNCHANGED <<tab, private>>
\* At most three tabs stay loaded. A sleeping tab has no WebView and loads its page again when it wakes.
Sleep == /\ tab = "hidden" /\ tab' = "asleep" /\ UNCHANGED <<page, private, asked, kept>>
Wake == /\ tab = "asleep" /\ tab' = "front" /\ kept' = 0 /\ UNCHANGED <<page, private, asked>>
Close == /\ tab \notin {"closed", "ended"} /\ tab' = "closed" /\ asked' = 0
         /\ kept' = IF DESIGN = "leaked" THEN kept ELSE 0
         /\ UNCHANGED <<page, private>>
\* History or site data is cleared, or memory runs short.
Clear == /\ kept' = 0 /\ asked' = 0 /\ UNCHANGED <<tab, page, private>>
EndSession == /\ private /\ tab # "ended" /\ tab' = "ended"
              /\ kept' = IF DESIGN = "private" THEN kept ELSE 0
              /\ asked' = 0 /\ UNCHANGED <<page, private>>
Next == EndSession \/ Ask \/ Frame \/ Leave \/ Settle \/ Return \/ Navigate \/ Sleep \/ Wake \/ Close \/ Clear
Spec == Init /\ [][Next]_vars

SessionCleared == tab = "ended" => kept = 0 /\ asked = 0
OnlyCurrent == kept # 0 => kept = page
ClosedIsGone == tab = "closed" => kept = 0
=============================================================================
