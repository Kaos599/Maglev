---- MODULE UserScripts ----
(*
 * Site-specific user scripts in Maglev's browser (issue #593).
 * Models persistence across app restarts, saving new scripts disabled until
 * reviewed and enabled, enabling/disabling/editing/removing, and site-scoped
 * execution on matching web page loads.
 *)
CONSTANTS Scripts, Sites, DESIGN
VARIABLES
  app,            \* "front" or "closed"
  saved,          \* scripts saved on disk
  enabled,        \* scripts marked enabled on disk
  reviewed,       \* scripts the user explicitly enabled after saving
  expectedOn,     \* ghost: scripts that should stay enabled across restarts
  sites,          \* [Scripts -> SUBSET Sites]: allowed sites per script on disk
  liveScripts,    \* in-memory enabled scripts passed to the browser view
  page,           \* "none", a site in Sites, or "nonweb"
  ran,            \* scripts that ran on the latest page load
  ranDisabled,    \* TRUE if a page load ran a script that was disabled or unsaved
  ranUnreviewed,  \* TRUE if a page load ran a script never enabled by the user
  ranOutside      \* TRUE if a page load ran a script on a non-matching or non-web page

vars == <<app, saved, enabled, reviewed, expectedOn, sites, liveScripts, page, ran, ranDisabled, ranUnreviewed, ranOutside>>

Pages == Sites \cup {"nonweb"}

TypeOK ==
  /\ app \in {"front", "closed"}
  /\ saved \subseteq Scripts
  /\ enabled \subseteq Scripts
  /\ reviewed \subseteq Scripts
  /\ expectedOn \subseteq Scripts
  /\ sites \in [Scripts -> SUBSET Sites]
  /\ liveScripts \subseteq Scripts
  /\ page \in Pages \cup {"none"}
  /\ ran \subseteq Scripts
  /\ ranDisabled \in BOOLEAN
  /\ ranUnreviewed \in BOOLEAN
  /\ ranOutside \in BOOLEAN

Init ==
  /\ app = "front"
  /\ saved = {}
  /\ enabled = {}
  /\ reviewed = {}
  /\ expectedOn = {}
  /\ sites = [s \in Scripts |-> {}]
  /\ liveScripts = {}
  /\ page = "none"
  /\ ran = {}
  /\ ranDisabled = FALSE
  /\ ranUnreviewed = FALSE
  /\ ranOutside = FALSE

\* User adds a script with at least one chosen site; saved disabled until reviewed.
\* app/settings/browser-user-scripts.tsx -> utils/browser/userScripts.ts addUserScript
YouAddScript(s, chosen) ==
  /\ app = "front"
  /\ s \notin saved
  /\ chosen # {}
  /\ saved' = saved \cup {s}
  /\ sites' = [sites EXCEPT ![s] = chosen]
  /\ IF DESIGN = "autoEnable"
     THEN /\ enabled' = enabled \cup {s}
          /\ expectedOn' = expectedOn \cup {s}
          /\ liveScripts' = liveScripts \cup {s}
     ELSE /\ UNCHANGED <<enabled, expectedOn, liveScripts>>
  /\ UNCHANGED <<app, reviewed, page, ran, ranDisabled, ranUnreviewed, ranOutside>>

\* User reviews and enables a saved script.
\* app/settings/browser-user-scripts.tsx -> utils/browser/userScripts.ts setUserScriptEnabled
YouEnableScript(s) ==
  /\ app = "front"
  /\ s \in saved \ enabled
  /\ enabled' = enabled \cup {s}
  /\ reviewed' = reviewed \cup {s}
  /\ expectedOn' = expectedOn \cup {s}
  /\ liveScripts' = liveScripts \cup {s}
  /\ UNCHANGED <<app, saved, sites, page, ran, ranDisabled, ranUnreviewed, ranOutside>>

\* User disables an enabled script.
\* app/settings/browser-user-scripts.tsx -> utils/browser/userScripts.ts setUserScriptEnabled
YouDisableScript(s) ==
  /\ app = "front"
  /\ s \in saved \cap enabled
  /\ enabled' = enabled \ {s}
  /\ expectedOn' = expectedOn \ {s}
  /\ liveScripts' = liveScripts \ {s}
  /\ UNCHANGED <<app, saved, reviewed, sites, page, ran, ranDisabled, ranUnreviewed, ranOutside>>

\* User edits a script's sites or code; turns it off until reviewed and re-enabled.
\* app/settings/browser-user-scripts.tsx -> utils/browser/userScripts.ts updateUserScript
YouEditSites(s, chosen) ==
  /\ app = "front"
  /\ s \in saved
  /\ chosen # {}
  /\ sites' = [sites EXCEPT ![s] = chosen]
  /\ enabled' = enabled \ {s}
  /\ reviewed' = reviewed \ {s}
  /\ expectedOn' = expectedOn \ {s}
  /\ liveScripts' = liveScripts \ {s}
  /\ UNCHANGED <<app, saved, page, ran, ranDisabled, ranUnreviewed, ranOutside>>

\* User removes a saved script.
\* app/settings/browser-user-scripts.tsx -> utils/browser/userScripts.ts removeUserScript
YouRemoveScript(s) ==
  /\ app = "front"
  /\ s \in saved
  /\ saved' = saved \ {s}
  /\ enabled' = enabled \ {s}
  /\ reviewed' = reviewed \ {s}
  /\ expectedOn' = expectedOn \ {s}
  /\ sites' = [sites EXCEPT ![s] = {}]
  /\ liveScripts' = liveScripts \ {s}
  /\ UNCHANGED <<app, page, ran, ranDisabled, ranUnreviewed, ranOutside>>

\* A page finishes loading in the browser.
\* modules/maglev-engine/android/.../browser/MaglevBrowserView.kt runUserScripts
PageLoads(p) ==
  /\ app = "front"
  /\ p \in Pages
  /\ LET toRun == IF DESIGN = "ignoreSites"
                  THEN liveScripts
                  ELSE {s \in liveScripts : p \in sites[s]}
     IN /\ page' = p
        /\ ran' = toRun
        /\ ranDisabled' = (ranDisabled \/ ((toRun \ (saved \cap enabled)) # {}))
        /\ ranUnreviewed' = (ranUnreviewed \/ ((toRun \ reviewed) # {}))
        /\ ranOutside' = (ranOutside \/ (\E s \in toRun : p \notin sites[s]))
  /\ UNCHANGED <<app, saved, enabled, reviewed, expectedOn, sites, liveScripts>>

\* Android kills Maglev: in-memory browser state is lost, disk storage stays.
AndroidKillsMaglev ==
  /\ app = "front"
  /\ app' = "closed"
  /\ page' = "none"
  /\ ran' = {}
  /\ liveScripts' = {}
  /\ enabled' = IF DESIGN = "forgetOnKill" THEN {} ELSE enabled
  /\ UNCHANGED <<saved, reviewed, expectedOn, sites, ranDisabled, ranUnreviewed, ranOutside>>

\* User reopens Maglev: scripts and their enabled flags load from disk.
\* utils/browser/userScripts.ts listUserScripts -> app/browser.tsx -> MaglevBrowser
YouOpenMaglev ==
  /\ app = "closed"
  /\ app' = "front"
  /\ liveScripts' = saved \cap enabled
  /\ UNCHANGED <<saved, enabled, reviewed, expectedOn, sites, page, ran, ranDisabled, ranUnreviewed, ranOutside>>

Next ==
  \/ \E s \in Scripts, c \in (SUBSET Sites \ {{}}) : YouAddScript(s, c) \/ YouEditSites(s, c)
  \/ \E s \in Scripts : YouEnableScript(s) \/ YouDisableScript(s) \/ YouRemoveScript(s)
  \/ \E p \in Pages : PageLoads(p)
  \/ AndroidKillsMaglev
  \/ YouOpenMaglev

Spec == Init /\ [][Next]_vars

\* Disabled or removed scripts never run on later page loads.
DisabledNeverRuns == ~ranDisabled

\* A newly added script never runs before the user enables it.
OnlyReviewedRuns == ~ranUnreviewed

\* Pages outside a script's site list (and non-web pages) never run that script.
NonMatchingNeverRuns == ~ranOutside

\* Saved scripts and their enabled state survive an app restart, and reach the live browser.
SavedSurvivesRestart ==
  /\ enabled = expectedOn
  /\ app = "front" => liveScripts = saved \cap enabled
====
