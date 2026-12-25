---------------------------- MODULE PageBlocking ----------------------------
(* One tab in the in-app browser, and when the filter engine's parts reach
   it: the network check on every request, and the specific element-hiding
   CSS and scriptlets in every frame.

   The chosen design: one fixed script registered with
   addDocumentStartJavaScript runs in every frame before the page's own
   scripts. It asks Maglev synchronously, through a JavaScript interface on
   the WebView, for this frame's CSS and scriptlets, and puts them in before it
   returns. WebView doesn't load the rest of the frame until it returns. The
   answer depends on the top page's switch, which the WebView keeps for the
   page it shows. Phase 1 has only the network check; the start script comes
   in phase 2 and scriptlets in phase 3, and the model checks the whole plan.

   Two ways to turn blocking off for a site:
     "Blocking on this site" in the site sheet: saved, the site joins
       Allowed sites, and it stays off until you turn it back on.
     "Reload without blocking" in the page menu: this visit only. It is kept
       for the tab while you stay on the site and ends when the tab goes to
       another site, turns private or stops being private, or when you tap
       "Turn it back on". A page that crashes doesn't end it: Reload opens
       the page that crashed, the way you had it.
   Turning either one reloads the page, and so does an exemption that ends
   while its page is on screen.

   Two frames are enough: the top document and one iframe from an ad server.
   Two sites are enough to see an exemption end when the tab leaves, and a
   tab that has gone on from the site it was opened with. *)

CONSTANT
  DESIGN      \* "startScript" (PageBlocking.cfg) or a rejected design named by its .cfg

Frames == {"top", "ad"}
Sites  == {"a", "b"}
First  == "a"   \* the site of the address the tab was opened with

VARIABLES
  siteOn,     \* "Blocking on this site" for each site, as the site sheet shows it
  sheetOff,   \* ghost: sites you turned off in the site sheet
  exempt,     \* the site this tab skips blocking for on this visit, or "none"
  asked,      \* ghost: the site you asked to see without blocking, while that visit lasts, or "none"
  site,       \* the site of the top page in the tab
  nav,        \* "none", "loading": a page is open, or "crashed": its process died and the tab is blank
  pageOn,     \* whether blocking was on when this page started
  doc,        \* each frame's document: "none" (not created) or "ready" (its scripts may run)
  filt,       \* frames where Maglev's CSS and scriptlets are in place
  pending,    \* frames waiting for an asynchronous answer ("asyncReply" only)
  ran,        \* frames where the page's own scripts have started
  early,      \* ghost: frames of a page with blocking on where the page's scripts started before Maglev's
  blocked     \* TRUE when a request on this page was blocked as an ad

vars == <<siteOn, sheetOff, exempt, asked, site, nav, pageOn, doc, filt, pending, ran, early, blocked>>

TypeOK ==
  /\ siteOn \in [Sites -> BOOLEAN] /\ sheetOff \subseteq Sites
  /\ exempt \in Sites \cup {"none"} /\ site \in Sites
  /\ asked \in Sites \cup {"none"}
  /\ pageOn \in BOOLEAN
  /\ nav \in {"none", "loading", "crashed"}
  /\ doc \in [Frames -> {"none", "ready"}]
  /\ filt \subseteq Frames /\ pending \subseteq Frames /\ ran \subseteq Frames /\ early \subseteq Frames
  /\ blocked \in BOOLEAN

Init ==
  /\ siteOn = [s \in Sites |-> TRUE]
  /\ sheetOff = {}
  /\ exempt = "none"
  /\ asked = "none"
  /\ site = "a"
  /\ nav = "none"
  /\ pageOn = TRUE
  /\ doc = [f \in Frames |-> "none"]
  /\ filt = {}
  /\ pending = {}
  /\ ran = {}
  /\ early = {}
  /\ blocked = FALSE

\* Whether a frame gets filters. "frameOrigin" asks with the frame's own
\* address, so an ad iframe is judged by the ad server's switch (never off).
On(f) == IF DESIGN = "frameOrigin" /\ f = "ad" THEN TRUE ELSE pageOn

\* Blocking for a page of site s, given the switch and the exemption.
Blocking(s, sw, ex) == sw[s] /\ ex # s

NewPage(on) ==
  /\ nav' = "loading"
  /\ pageOn' = on
  /\ doc' = [f \in Frames |-> "none"]
  /\ filt' = {}
  /\ pending' = {}
  /\ ran' = {}
  /\ early' = {}
  /\ blocked' = FALSE

\* You open a link, type an address, reload, or go back. Going to another
\* site ends this visit's exemption.
Navigate(s) ==
  /\ site' = s
  /\ exempt' = IF exempt = s THEN exempt ELSE "none"
  /\ asked' = IF asked = s THEN asked ELSE "none"
  /\ NewPage(Blocking(s, siteOn, IF exempt = s THEN exempt ELSE "none"))
  /\ UNCHANGED <<siteOn, sheetOff>>

\* A frame's document is created. The top one comes first.
\* startScript:   the start script asks Maglev and puts the CSS and scriptlets in before WebView goes on.
\* onPageStarted: nothing yet; today's fixed CSS goes in later, from onPageStarted, top frame only.
\* asyncReply:    the start script posts a message; the answer comes back later.
DocCreated(f) ==
  /\ nav = "loading"
  /\ doc[f] = "none"
  /\ f = "ad" => doc["top"] = "ready"
  /\ doc' = [doc EXCEPT ![f] = "ready"]
  /\ CASE DESIGN = "onPageStarted" -> UNCHANGED <<filt, pending>>
       [] DESIGN = "asyncReply" -> /\ pending' = IF On(f) THEN pending \cup {f} ELSE pending
                                   /\ UNCHANGED filt
       [] OTHER -> /\ filt' = IF On(f) THEN filt \cup {f} ELSE filt
                   /\ UNCHANGED pending
  /\ UNCHANGED <<siteOn, sheetOff, exempt, asked, site, nav, pageOn, ran, early, blocked>>

\* onPageStarted: evaluateJavascript, top frame only, whenever the UI thread gets to it.
InjectLate ==
  /\ DESIGN = "onPageStarted"
  /\ nav = "loading"
  /\ pageOn
  /\ doc["top"] = "ready"
  /\ "top" \notin filt
  /\ filt' = filt \cup {"top"}
  /\ UNCHANGED <<siteOn, sheetOff, exempt, asked, site, nav, pageOn, doc, pending, ran, early, blocked>>

\* asyncReply: the answer to the posted message arrives.
ReplyArrives(f) ==
  /\ f \in pending
  /\ pending' = pending \ {f}
  /\ filt' = filt \cup {f}
  /\ UNCHANGED <<siteOn, sheetOff, exempt, asked, site, nav, pageOn, doc, ran, early, blocked>>

\* The frame's own scripts start (its first <script>, or an inline one).
PageScript(f) ==
  /\ nav = "loading"
  /\ doc[f] = "ready"
  /\ f \notin ran
  /\ ran' = ran \cup {f}
  /\ early' = IF pageOn /\ f \notin filt THEN early \cup {f} ELSE early
  /\ UNCHANGED <<siteOn, sheetOff, exempt, asked, site, nav, pageOn, doc, filt, pending, blocked>>

\* A request for an ad from a frame. The network check runs in
\* shouldInterceptRequest with the top page as the source, and reads the
\* page's switch. Miners are blocked either way; the model has only ads.
AdRequest(f) ==
  /\ nav = "loading"
  /\ doc[f] = "ready"
  /\ blocked' = (blocked \/ pageOn)
  /\ UNCHANGED <<siteOn, sheetOff, exempt, asked, site, nav, pageOn, doc, filt, pending, ran, early>>

\* You turn "Blocking on this site" on or off in the site sheet. The page
\* reloads with the new value, and any exemption for this visit ends: the
\* switch now says what you want. "noReload" saves the switch and leaves the
\* page as it is.
FlipSite ==
  /\ nav = "loading"
  /\ siteOn' = [siteOn EXCEPT ![site] = ~siteOn[site]]
  /\ sheetOff' = IF siteOn[site] THEN sheetOff \cup {site} ELSE sheetOff \ {site}
  /\ IF DESIGN = "noReload"
       THEN UNCHANGED <<exempt, asked, nav, pageOn, doc, filt, pending, ran, early, blocked>>
       ELSE /\ exempt' = "none"
            /\ asked' = "none"
            /\ NewPage(~siteOn[site])
  /\ UNCHANGED site

\* "Reload without blocking" in the page menu: the page reloads with blocking
\* off for this visit, and a note says "Blocking is off for this visit" with
\* "Turn it back on". "siteOff" (the first draft) turned the site switch off.
ReloadWithout ==
  /\ nav = "loading"
  /\ pageOn
  /\ IF DESIGN = "siteOff"
       THEN /\ siteOn' = [siteOn EXCEPT ![site] = FALSE]
            /\ UNCHANGED <<exempt, asked>>
       ELSE /\ exempt' = site
            /\ asked' = site
            /\ UNCHANGED siteOn
  /\ NewPage(FALSE)
  /\ UNCHANGED <<sheetOff, site>>

\* "Turn it back on" on the note, or "Reload with blocking" in the page menu.
EndExemption ==
  /\ nav = "loading"
  /\ exempt = site
  /\ exempt' = "none"
  /\ asked' = "none"
  /\ NewPage(siteOn[site])
  /\ UNCHANGED <<siteOn, sheetOff, site>>

\* The tab turns private, or stops being private. The page loads again, and
\* what you asked for in one kind of tab never holds in the other.
\* "keepAcrossPrivate" takes the exemption along.
PrivateChanges ==
  /\ nav = "loading"
  /\ exempt' = IF DESIGN = "keepAcrossPrivate" THEN exempt ELSE "none"
  /\ asked' = "none"
  /\ NewPage(Blocking(site, siteOn, IF DESIGN = "keepAcrossPrivate" THEN exempt ELSE "none"))
  /\ UNCHANGED <<siteOn, sheetOff, site>>

\* The page's process dies and the tab stays blank until it loads again
\* (Reload, or Navigate). The visit isn't over: you asked to see this site
\* without blocking and haven't left it. "crashForgets" starts over with
\* blocking on.
Crash ==
  /\ nav = "loading"
  /\ nav' = "crashed"
  /\ exempt' = IF DESIGN = "crashForgets" THEN "none" ELSE exempt
  /\ UNCHANGED <<siteOn, sheetOff, asked, site, pageOn, doc, filt, pending, ran, early, blocked>>

\* Reload on a tab whose page crashed. The new WebView has no address, so the
\* tab must have kept the one of that page. "reloadsFirst" opens the address
\* the tab was opened with. You asked for no other site, so `asked` stays.
Reload ==
  /\ nav = "crashed"
  /\ LET s  == IF DESIGN = "reloadsFirst" THEN First ELSE site
         ex == IF exempt = s THEN exempt ELSE "none"
     IN /\ site' = s
        /\ exempt' = ex
        /\ NewPage(Blocking(s, siteOn, ex))
  /\ UNCHANGED <<siteOn, sheetOff, asked>>

\* The tab is closed or goes back to the start page: its view goes, and the
\* visit with it.
Leave ==
  /\ nav # "none"
  /\ nav' = "none"
  /\ exempt' = "none"
  /\ asked' = "none"
  /\ UNCHANGED <<siteOn, sheetOff, site, pageOn, doc, filt, pending, ran, early, blocked>>

Next ==
  \/ \E s \in Sites : Navigate(s)
  \/ InjectLate \/ FlipSite \/ ReloadWithout \/ EndExemption
  \/ PrivateChanges \/ Crash \/ Reload \/ Leave
  \/ \E f \in Frames : DocCreated(f) \/ ReplyArrives(f) \/ PageScript(f) \/ AdRequest(f)

Spec == Init /\ [][Next]_vars

\* Rules.

\* On a page with blocking on, in every frame, Maglev's CSS and scriptlets are
\* in place before the page's own scripts start.
ScriptletsFirst == early = {}

\* On a page with blocking off, no ad request is blocked and no Maglev CSS or
\* scriptlet goes into any frame, the ad iframe included.
OffMeansOff == (nav = "loading" /\ ~pageOn) => (~blocked /\ filt = {} /\ pending = {})

\* The page on screen runs with what the site switch and the exemption say.
PageFollowsSwitch == nav = "loading" => pageOn = Blocking(site, siteOn, exempt)

\* "Reload without blocking" is for one visit. It never changes the site
\* switch (only you do, in the site sheet), and it never follows the tab to
\* another site.
OneVisitOnly ==
  /\ \A s \in Sites : ~siteOn[s] => s \in sheetOff
  /\ exempt \in {"none", site}

\* Blocking is skipped for the visit you asked for and for no other: a crash
\* doesn't take it away, and a tab that turns private or normal doesn't bring
\* it along.
ExemptAsAsked == exempt = asked

\* Reload after a crash shows the site that crashed, however the tab got there.
ReloadStays == [][Reload => site' = site]_vars
=============================================================================
