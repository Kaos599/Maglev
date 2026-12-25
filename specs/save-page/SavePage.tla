------------------------------ MODULE SavePage ------------------------------
(* Save as PDF in the browser's page menu. Maglev hands the page to Android's
   print screen, which asks the page for the PDF whenever it wants, on its own
   time. The page can go away under it: the tab closes, private browsing ends,
   the page's process dies, or the site moves on to another page by itself.

   Android does not always say that the print screen has closed. Going back
   while it still starts says nothing, and neither does a print service that
   dies, or Maglev's own screen being closed under it. What Maglev can always
   see is that its own screen is in front again.

   Four things must hold. A page is never handed over twice at once: WebView
   throws when it is asked for a second PDF while it still writes one. A page
   that has gone is never asked again. No other page is ever saved in its
   place. And Save as PDF never stays refused after the print screen closed. *)

EXTENDS Naturals

CONSTANT DESIGN \* "guarded" (SavePage.cfg), or a rejected one named in its own .cfg

VARIABLES
  page,    \* the page in the tab: "loading", "ready" or "gone"
  open,    \* print screens open for the page in the tab
  left,    \* print screens still open for a page the tab has moved on from
  old,     \* print screens still open for a page that has gone with its tab
  late,    \* print screens that closed without a word: Android may still say so later, or never
  covered, \* Maglev's screen is behind a print screen, so nobody can tap in Maglev
  writing, \* PDFs WebView is writing from this page right now
  held,    \* Maglev's note that this page is being saved; Save as PDF is refused while it is set
  crashed, \* Maglev went down with an error nobody caught
  wrong    \* a print screen got a PDF of another page than the one you saved

vars == <<page, open, left, old, late, covered, writing, held, crashed, wrong>>

TypeOK ==
  /\ page \in {"loading", "ready", "gone"}
  /\ open \in 0..2
  /\ left \in 0..2
  /\ old \in 0..2
  /\ late \in 0..1
  /\ covered \in BOOLEAN
  /\ writing \in 0..2
  /\ held \in BOOLEAN
  /\ crashed \in BOOLEAN
  /\ wrong \in BOOLEAN

Init ==
  /\ page = "loading"
  /\ open = 0
  /\ left = 0
  /\ old = 0
  /\ late = 0
  /\ covered = FALSE
  /\ writing = 0
  /\ held = FALSE
  /\ crashed = FALSE
  /\ wrong = FALSE

PageLoads ==
  /\ page = "loading"
  /\ page' = "ready"
  /\ UNCHANGED <<open, left, old, late, covered, writing, held, crashed, wrong>>

\* You tap Save as PDF. A second tap can arrive before the print screen shows.
YouSave ==
  /\ page = "ready"
  /\ ~covered
  /\ DESIGN = "noNote" \/ ~held
  /\ open + left + old < 2
  /\ open' = open + 1
  /\ held' = TRUE
  /\ UNCHANGED <<page, left, old, late, covered, writing, crashed, wrong>>

\* Before the print screen shows, you open and close the page menu again. Maglev's window gets the focus back from the
\* menu, not from the print screen, so this says nothing about the print screen.
YouCloseTheMenu ==
  /\ ~covered
  /\ held' = IF DESIGN = "focusClears" THEN FALSE ELSE held
  /\ UNCHANGED <<page, open, left, old, late, covered, writing, crashed, wrong>>

\* Android puts Maglev's screen behind the print screen before it starts it.
PrintScreenCovers ==
  /\ ~covered
  /\ open + left + old > 0
  /\ covered' = TRUE
  /\ UNCHANGED <<page, open, left, old, late, writing, held, crashed, wrong>>

\* The print screen asks for the PDF: for its preview, for a new paper size, for the file.
AndroidAsksForPdf ==
  /\ covered
  /\ open > 0
  /\ writing < 2
  /\ IF writing = 0
       THEN /\ writing' = 1
            /\ UNCHANGED crashed
       ELSE \* WebView throws. Maglev catches it and answers "failed"; the print screen offers another try.
            /\ crashed' = (crashed \/ DESIGN = "letsItThrow")
            /\ UNCHANGED writing
  /\ UNCHANGED <<page, open, left, old, late, covered, held, wrong>>

PdfWritten ==
  /\ writing > 0
  /\ writing' = writing - 1
  /\ UNCHANGED <<page, open, left, old, late, covered, held, crashed, wrong>>

\* You leave the print screen, or it saved the file. Android says so. A PDF still being written goes on for a moment.
PrintScreenCloses ==
  /\ covered
  /\ \/ open > 0 /\ open' = open - 1 /\ UNCHANGED left
     \/ left > 0 /\ left' = left - 1 /\ UNCHANGED open
  /\ held' = FALSE
  /\ UNCHANGED <<page, old, late, covered, writing, crashed, wrong>>

\* You go back while the print screen still starts, or the print service dies. Android says nothing now.
PrintScreenClosesSilently ==
  /\ covered
  /\ late = 0
  /\ \/ open > 0 /\ open' = open - 1 /\ UNCHANGED left
     \/ left > 0 /\ left' = left - 1 /\ UNCHANGED open
  /\ late' = 1
  /\ UNCHANGED <<page, old, covered, writing, held, crashed, wrong>>

\* Android says it after all, when Maglev is long back in front. It must not clear the note of a later save.
LateWord ==
  /\ late > 0
  /\ late' = 0
  /\ held' = IF DESIGN = "anyCloseClears" THEN FALSE ELSE held
  /\ UNCHANGED <<page, open, left, old, covered, writing, crashed, wrong>>

\* No print screen is left over Maglev's screen, so the note no longer counts, whatever Android said.
MaglevComesBack ==
  /\ covered
  /\ open + left + old = 0
  /\ covered' = FALSE
  /\ held' = IF DESIGN \in {"waitsForFinish", "missesSilentClose"} THEN held ELSE FALSE
  /\ UNCHANGED <<page, open, left, old, late, writing, crashed, wrong>>

\* The site moves on to another page by itself, for example to its sign-in page after some idle minutes. The print
\* screen stays open, but its page has gone.
PageMovesOn ==
  /\ page = "ready"
  /\ page' = "loading"
  /\ left' = left + open
  /\ open' = 0
  /\ UNCHANGED <<old, late, covered, writing, held, crashed, wrong>>

\* The print screen asks for the PDF of a page the tab has moved on from. Maglev answers "failed".
AndroidAsksForLeftPage ==
  /\ covered
  /\ left > 0
  /\ wrong' = (wrong \/ DESIGN = "asksNextPage")
  /\ UNCHANGED <<page, open, left, old, late, covered, writing, held, crashed>>

\* The tab closes, private browsing ends, or the page's process dies. WebView ends what it was writing.
PageGoes ==
  /\ page # "gone"
  /\ page' = "gone"
  /\ old' = old + open + left
  /\ open' = 0
  /\ left' = 0
  /\ writing' = 0
  /\ held' = FALSE
  /\ UNCHANGED <<late, covered, crashed, wrong>>

NewPage ==
  /\ page = "gone"
  /\ page' = "loading"
  /\ UNCHANGED <<open, left, old, late, covered, writing, held, crashed, wrong>>

\* The print screen of a page that has gone asks for its PDF. Maglev answers "failed" without touching the page.
AndroidAsksForGonePage ==
  /\ covered
  /\ old > 0
  /\ crashed' = (crashed \/ DESIGN = "asksGonePage")
  /\ UNCHANGED <<page, open, left, old, late, covered, writing, held, wrong>>

OldPrintScreenCloses ==
  /\ covered
  /\ old > 0
  /\ old' = old - 1
  /\ UNCHANGED <<page, open, left, late, covered, writing, held, crashed, wrong>>

\* Android closes Maglev's screen under the print screen. The print screen goes with it and never says it finished.
AndroidClosesTheScreen ==
  /\ open + left > 0
  /\ open' = 0
  /\ left' = 0
  /\ old' = 0
  /\ covered' = FALSE
  /\ held' = IF DESIGN = "waitsForFinish" THEN held ELSE FALSE
  /\ UNCHANGED <<page, late, writing, crashed, wrong>>

Next ==
  \/ PageLoads \/ YouSave \/ YouCloseTheMenu \/ PrintScreenCovers
  \/ AndroidAsksForPdf \/ PdfWritten \/ PrintScreenCloses \/ PrintScreenClosesSilently \/ LateWord
  \/ MaglevComesBack \/ PageMovesOn \/ AndroidAsksForLeftPage
  \/ PageGoes \/ NewPage \/ AndroidAsksForGonePage \/ OldPrintScreenCloses
  \/ AndroidClosesTheScreen

Spec == Init /\ [][Next]_vars

\* One print screen for one page at a time.
OneAtATime == open <= 1

\* When Maglev is in front, Save as PDF is refused only for a print screen that is about to show.
NeverStuck == held /\ ~covered => open + left > 0

\* Nothing the print screen asks brings Maglev down.
NeverCrashes == ~crashed

\* The file holds the page you saved, never the one that came after it.
NeverAnotherPage == ~wrong
=============================================================================
