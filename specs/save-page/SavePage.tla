------------------------------ MODULE SavePage ------------------------------
(* Save as PDF in the browser's page menu. Maglev hands the page to Android's
   print screen, which asks the page for the PDF whenever it wants, on its own
   time. The page can go away under it: the tab closes, private browsing ends,
   or the page's process dies. Android can also close Maglev's screen under
   the print screen, and then it never says that it finished.

   Three things must hold. A page is never handed over twice at once: WebView
   throws when it is asked for a second PDF while it still writes one. A page
   that has gone is never asked again. And Save as PDF never stays refused
   after the print screen has closed. *)

EXTENDS Naturals

CONSTANT DESIGN \* "guarded" (SavePage.cfg), or a rejected one named in its own .cfg

VARIABLES
  page,    \* the page in the tab: "loading", "ready" or "gone"
  open,    \* print screens open for this page
  old,     \* print screens still open for a page that has gone
  writing, \* PDFs WebView is writing from this page right now
  held,    \* Maglev's note that this page is being saved; Save as PDF is refused while it is set
  crashed  \* Maglev went down with an error nobody caught

vars == <<page, open, old, writing, held, crashed>>

TypeOK ==
  /\ page \in {"loading", "ready", "gone"}
  /\ open \in 0..2
  /\ old \in 0..2
  /\ writing \in 0..2
  /\ held \in BOOLEAN
  /\ crashed \in BOOLEAN

Init ==
  /\ page = "loading"
  /\ open = 0
  /\ old = 0
  /\ writing = 0
  /\ held = FALSE
  /\ crashed = FALSE

PageLoads ==
  /\ page = "loading"
  /\ page' = "ready"
  /\ UNCHANGED <<open, old, writing, held, crashed>>

\* You tap Save as PDF. A second tap can arrive before the print screen shows.
YouSave ==
  /\ page = "ready"
  /\ DESIGN = "noNote" \/ ~held
  /\ open + old < 2
  /\ open' = open + 1
  /\ held' = TRUE
  /\ UNCHANGED <<page, old, writing, crashed>>

\* The print screen asks for the PDF: for its preview, for a new paper size, for the file.
AndroidAsksForPdf ==
  /\ open > 0
  /\ writing < 2
  /\ IF writing = 0
       THEN /\ writing' = 1
            /\ UNCHANGED crashed
       ELSE \* WebView throws. Maglev catches it and answers "failed"; the print screen offers another try.
            /\ crashed' = (crashed \/ DESIGN = "letsItThrow")
            /\ UNCHANGED writing
  /\ UNCHANGED <<page, open, old, held>>

PdfWritten ==
  /\ writing > 0
  /\ writing' = writing - 1
  /\ UNCHANGED <<page, open, old, held, crashed>>

\* You leave the print screen, or it saved the file. Android says so. A PDF still being written goes on for a moment.
PrintScreenCloses ==
  /\ open > 0
  /\ open' = open - 1
  /\ held' = FALSE
  /\ UNCHANGED <<page, old, writing, crashed>>

\* The tab closes, private browsing ends, or the page's process dies. WebView ends what it was writing.
PageGoes ==
  /\ page # "gone"
  /\ page' = "gone"
  /\ old' = old + open
  /\ open' = 0
  /\ writing' = 0
  /\ held' = FALSE
  /\ UNCHANGED crashed

NewPage ==
  /\ page = "gone"
  /\ page' = "loading"
  /\ UNCHANGED <<open, old, writing, held, crashed>>

\* The print screen of a page that has gone asks for its PDF. Maglev answers "failed" without touching the page.
AndroidAsksForGonePage ==
  /\ old > 0
  /\ crashed' = (crashed \/ DESIGN = "asksGonePage")
  /\ UNCHANGED <<page, open, old, writing, held>>

\* That print screen closes. It must not clear the note of the page that came after.
OldPrintScreenCloses ==
  /\ old > 0
  /\ old' = old - 1
  /\ held' = IF DESIGN = "anyCloseClears" THEN FALSE ELSE held
  /\ UNCHANGED <<page, open, writing, crashed>>

\* Android closes Maglev's screen under the print screen. The print screen goes with it and never says it finished.
\* Maglev sees that the screen it opened from is gone the next time you tap Save as PDF, so the note no longer counts.
AndroidClosesTheScreen ==
  /\ open > 0
  /\ open' = 0
  /\ old' = 0
  /\ held' = (DESIGN = "waitsForFinish")
  /\ UNCHANGED <<page, writing, crashed>>

Next ==
  \/ PageLoads \/ YouSave \/ AndroidAsksForPdf \/ PdfWritten \/ PrintScreenCloses
  \/ PageGoes \/ NewPage \/ AndroidAsksForGonePage \/ OldPrintScreenCloses
  \/ AndroidClosesTheScreen

Spec == Init /\ [][Next]_vars

\* One print screen for one page at a time.
OneAtATime == open <= 1

\* Save as PDF is refused only while the page's print screen is open.
NeverStuck == held => open > 0

\* Nothing the print screen asks brings Maglev down.
NeverCrashes == ~crashed
=============================================================================
