------------------------- MODULE HiddenRequests -------------------------
\* One request whose address says nothing and that a worker may have made. The app holds it. Once a player has clearly
\* used the answer, the app hands the address to the one frame of the site that asked, and that frame's script reads its
\* first bytes. A second read can use up a link or upset a session, so in doubt the address is not handed out.
EXTENDS Naturals
CONSTANT Design
VARIABLES doc, site, private, embed, held,
          state, from, named, own, ended, listed, fed, old, born, at
page == <<doc, site, private, embed, held>>
facts == <<from, named, own, born>>
vars == <<page, state, facts, ended, listed, fed, old, at>>

\* The page is of site A. It can hold one embedded frame, of its own site or of another.
Frames == {"main", "embed"}
SiteOf(f) == IF f = "main" THEN "A" ELSE site
Live == {"main"} \cup (IF embed = "live" THEN {"embed"} ELSE {})

Blank == /\ state = "none" /\ from = "main" /\ named = FALSE /\ own = FALSE /\ born = 0
         /\ ended = FALSE /\ listed = FALSE /\ fed = FALSE /\ old = FALSE /\ at = "none"
Init == /\ doc = 1 /\ site \in {"A", "B"} /\ private \in BOOLEAN
        /\ embed = "absent" /\ held = {"main"} /\ Blank

\* held never shrinks: a frame that has left may have made the request.
Join == /\ embed = "absent" /\ embed' = "live" /\ held' = held \cup {"embed"}
        /\ UNCHANGED <<doc, site, private, state, facts, ended, listed, fed, old, at>>
Gone == /\ embed = "live" /\ embed' = "gone"
        /\ UNCHANGED <<doc, site, private, held, state, facts, ended, listed, fed, old, at>>

\* n: the request carries a Referer. o: the frame asked by itself, so its list names the request. The list does so only
\* when the request has ended, and the app cannot tell which kind it holds.
Ask(f, n, o) == /\ state = "none" /\ f \in Live
                /\ state' = "held" /\ from' = f /\ named' = n /\ own' = o /\ born' = doc
                /\ UNCHANGED <<page, ended, listed, fed, old, at>>
End == /\ state # "none" /\ ~ended /\ ended' = TRUE
       /\ UNCHANGED <<page, state, facts, listed, fed, old, at>>
Listed == /\ own /\ ended /\ ~listed /\ listed' = TRUE
          /\ UNCHANGED <<page, state, facts, ended, fed, old, at>>

\* Three numbered media pieces were asked for from below the address, after it. A player finds them in a playlist it has
\* read to its end, which is what makes this imply ended.
Feed == /\ state = "held" /\ ended /\ ~fed /\ fed' = TRUE
        /\ UNCHANGED <<page, state, facts, ended, listed, old, at>>
\* The request's own age, not that of a timer some other request started.
Age == /\ state = "held" /\ ~old /\ old' = TRUE
       /\ UNCHANGED <<page, state, facts, ended, listed, fed, at>>

\* The only frame its site ever had here. Without a Referer the request can be any frame's.
Single(f) == \A g \in held : SiteOf(g) = SiteOf(f) => g = f
Named(f) == SiteOf(f) = SiteOf(from) /\ (Design = "sibling" \/ Single(f))
Only(f) == CASE Design = "anyFrame" -> TRUE
             [] Design = "liveOnly" -> \A g \in Live : SiteOf(g) = SiteOf(f)
             [] Design = "sibling" -> \A g \in held : SiteOf(g) = SiteOf(f)
             [] OTHER -> held = {f}
Offer(f) == /\ state = "held" /\ f \in Live /\ (~private \/ Design = "private")
            /\ (fed /\ old) \/ Design = "early"
            /\ IF named THEN Named(f) ELSE Only(f)
            /\ state' = "offered" /\ at' = f
            /\ UNCHANGED <<page, facts, ended, listed, fed, old>>

\* The script first takes the entries its list has not delivered yet, so an ended request of its own is known.
Known == own /\ at = from /\ (listed \/ (ended /\ Design # "unlisted"))
Judge == /\ state = "offered" /\ at \in Live
         /\ state' = IF Known THEN "known" ELSE "read"
         /\ UNCHANGED <<page, facts, ended, listed, fed, old, at>>
Answer(s) == /\ state = "read" /\ state' = s
             /\ UNCHANGED <<page, facts, ended, listed, fed, old, at>>

\* Another document of this tab. The app drops what it held. A late answer carries the old document's number
\* and is refused, which ManifestEvidence covers.
Navigate == /\ doc = 1 /\ doc' = 2 /\ embed' = "absent" /\ held' = {"main"}
            /\ IF Design = "keep" THEN UNCHANGED <<state, facts, ended, listed, fed, old, at>>
               ELSE /\ state' = "none" /\ from' = "main" /\ named' = FALSE /\ own' = FALSE /\ born' = 0
                    /\ ended' = FALSE /\ listed' = FALSE /\ fed' = FALSE /\ old' = FALSE /\ at' = "none"
            /\ UNCHANGED <<site, private>>

Next == Join \/ Gone \/ End \/ Listed \/ Feed \/ Age \/ Judge \/ Navigate
        \/ (\E f \in Frames, n \in BOOLEAN, o \in BOOLEAN : Ask(f, n, o))
        \/ (\E f \in Frames : Offer(f))
        \/ (\E s \in {"row", "other"} : Answer(s))
        \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars

Asked == state \in {"read", "row", "other"}
\* No site learns what another one asked for.
OwnSite == at # "none" => SiteOf(at) = SiteOf(from)
NoPrivate == private => state \in {"none", "held"}
\* What any frame of the page asked for itself is not asked for again.
AskedOnce == Asked => ~own
\* A request still open, such as a long poll, is never asked for a second time beside it.
Finished == Asked => ended
Current == state # "none" => born = doc
=========================================================================
