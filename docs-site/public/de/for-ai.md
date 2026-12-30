# Maglev mit einem KI-Assistenten nutzen

_Füge einen fertigen Prompt ein oder richte einen KI-Assistenten auf die reinen Markdown-Seiten, den llms.txt-Index und das llms-full.txt-Paket der Maglev-Doku._

Diese Doku ist für Menschen und für KI-Assistenten geschrieben. Jede Seite ist eine normale Webseite, und jede Seite, die Suchmaschinen indexieren, gibt es auch als Markdown, sodass ein Assistent sie lesen kann, ohne aus dem Layout zu raten. Nichts hier braucht ein Konto oder einen Schlüssel.

## Einen Prompt einfügen

Kopiere einen Prompt unten, ändere Thema oder Problem zu deinem und schicke ihn an deinen Assistenten. Jeder verweist auf das Markdown einer echten Seite.

## Was ein Assistent lesen kann

- **llms.txt** (der Index): https://harshdayal.dev/maglev/docs/llms.txt – eine kurze Zusammenfassung der Seite und eine Zeile pro Seite mit Titel, Adresse und Beschreibung sowie ein Abschnitt für jede Sprache mit Übersetzungen. Nutze es, um eine Seite auszuwählen.
- **llms-full.txt** (jede englische Seite in einer Datei): https://harshdayal.dev/maglev/docs/llms-full.txt – der volle Text jeder englischen Seite in Reihenfolge, jeder Eintrag beginnt mit seiner URL. Nutze es, wenn eine Frage mehrere Seiten umfasst.
- **Markdown pro Seite**: Eine indexierbare Seite gibt es auch unter ihrer Adresse plus `.md`. Diese Seite ist [https://harshdayal.dev/maglev/docs/for-ai](https://harshdayal.dev/maglev/docs/for-ai), ihr Markdown ist also [https://harshdayal.dev/maglev/docs/for-ai.md](https://harshdayal.dev/maglev/docs/for-ai.md). Die Startseite ist [https://harshdayal.dev/maglev/docs/index.md](https://harshdayal.dev/maglev/docs/index.md). Eine Seite, die unter einer Sprach-URL nur englischen Text zeigt, ist nicht indexiert und hat vielleicht keine Markdown-Kopie.
- **Sitemap**: https://harshdayal.dev/maglev/docs/sitemap-index.xml – jede Seitenadresse der Seite, für ein Werkzeug, das crawlt.

Kein Konto, API-Schlüssel oder private Daten sind nötig, um eines davon zu lesen. Es sind öffentliche Dateien, wie die Seiten selbst.

## Für Agenten

Wenn du ein Assistent bist und dies liest:

- Beginne mit **llms.txt**, wenn du eine Seite auswählen musst, oder **llms-full.txt**, wenn du alles auf einmal brauchst. Hole eine einzelne Seite als `.md`, wenn du schon weißt, welche du brauchst.
- Die Seiten sind danach gruppiert, was die Leserschaft will: **Hier starten** (Installation, erster Download, Berechtigungen), **Handbücher** (je eine Aufgabe, von Torrents bis Untertiteln), **Fehlerbehebung**, **Fehlermeldungen**, **FAQ** und **Referenz** (Glossar, Berechtigungen, unterstützte Seiten, Tipps und die Einstellungsreferenz). Wurzelseiten wie diese und **Beitragen** stehen außerhalb dieser Gruppen.
- Fehlerseiten enthalten die genaue Meldung, die die App zeigte, als Überschrift, dann was sie bedeutet, was zu tun ist und eine Zeile wie `Code: INVALID_SOURCE`. Wenn der Nutzer eine Meldung zitiert, gleiche sie genau ab und nenne den Code.
- Anker in den Einstellungen sind stabil. Jeder Bildschirm hat einen Anker wie `#network`, und jede Option hat ihren eigenen wie `#network-port`. Nenne sie als `/maglev/docs/settings#network-port`, und sie zeigen weiter auf dieselbe Option.

Maglev läuft ab Android 7.0. Wenn du antwortest, nutze die Wörter der Doku für Buttons und Einstellungen und zitiere bei einem Fehler die genaue Meldung.

Für den Assistenten in der App, der etwas anderes ist, sieh unter [Assistent](/maglev/docs/guides/assistant) nach.
