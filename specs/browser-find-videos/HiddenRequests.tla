------------------------- MODULE HiddenRequests -------------------------
\* One request whose address says nothing and that a worker may have made. The app holds it, hands it to a player
\* frame of the site that asked for it, and that frame's script judges it by its first bytes.
EXTENDS Naturals
CONSTANT Design
VARIABLES doc, site, private, embed, seen, state, from, named, own, born, at
page == <<doc, site, private, embed, seen>>
vars == <<page, state, from, named, own, born, at>>

\* The page is of site A. It can hold one embedded frame, of its own site or of another.
Frames == {"main", "embed"}
SiteOf(f) == IF f = "main" THEN "A" ELSE site
Live == {"main"} \cup (IF embed = "live" THEN {"embed"} ELSE {})

Init == /\ doc = 1 /\ site \in {"A", "B"} /\ private \in BOOLEAN
        /\ embed = "absent" /\ seen = {"A"}
        /\ state = "none" /\ from = "main" /\ named = FALSE /\ own = FALSE /\ born = 0 /\ at = "none"

Join == /\ embed = "absent" /\ embed' = "live" /\ seen' = seen \cup {site}
        /\ UNCHANGED <<doc, site, private, state, from, named, own, born, at>>
Gone == /\ embed = "live" /\ embed' = "gone"
        /\ UNCHANGED <<doc, site, private, seen, state, from, named, own, born, at>>

\* n: the request carries a Referer. o: the frame's own list names it, so no worker made it.
Ask(f, n, o) == /\ state = "none" /\ f \in Live
                /\ state' = "held" /\ from' = f /\ named' = n /\ own' = o /\ born' = doc /\ at' = "none"
                /\ UNCHANGED page

\* Without a Referer it can be any frame's, one that has left included.
Only(f) == CASE Design = "anyFrame" -> TRUE
             [] Design = "liveOnly" -> \A g \in Live : SiteOf(g) = SiteOf(f)
             [] OTHER -> seen = {SiteOf(f)}
Offer(f) == /\ state = "held" /\ f \in Live /\ (~private \/ Design = "private")
            /\ IF named THEN SiteOf(f) = SiteOf(from) ELSE Only(f)
            /\ state' = "offered" /\ at' = f
            /\ UNCHANGED <<page, from, named, own, born>>

Judge == /\ state = "offered" /\ at \in Live
         /\ state' = IF own /\ at = from /\ Design # "again" THEN "known" ELSE "read"
         /\ UNCHANGED <<page, from, named, own, born, at>>
Answer(s) == /\ state = "read" /\ state' = s
             /\ UNCHANGED <<page, from, named, own, born, at>>

\* Another document of this tab. The app drops what it held. A late answer carries the old document's number
\* and is refused, which ManifestEvidence covers.
Navigate == /\ doc = 1 /\ doc' = 2 /\ embed' = "absent" /\ seen' = {"A"}
            /\ IF Design = "keep" THEN UNCHANGED <<state, from, named, own, born, at>>
               ELSE /\ state' = "none" /\ from' = "main" /\ named' = FALSE /\ own' = FALSE
                    /\ born' = 0 /\ at' = "none"
            /\ UNCHANGED <<site, private>>

Next == Join \/ Gone \/ Judge \/ Navigate
        \/ (\E f \in Frames, n \in BOOLEAN, o \in BOOLEAN : Ask(f, n, o))
        \/ (\E f \in Frames : Offer(f))
        \/ (\E s \in {"row", "other"} : Answer(s))
        \/ UNCHANGED vars
Spec == Init /\ [][Next]_vars

\* No site learns what another one asked for.
OwnSite == at # "none" => SiteOf(at) = SiteOf(from)
NoPrivate == private => state \in {"none", "held"}
\* What the page asked for itself is not asked for again.
AskedOnce == (own /\ at = from) => state \notin {"read", "row", "other"}
Current == state # "none" => born = doc
=========================================================================
