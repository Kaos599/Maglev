---
title: "Zur Dokumentation beitragen"
description: "Wie du einen Fehler in Maglev Docs meldest, eine Markdown- oder MDX-Seite bearbeitest, Generatoren und Stilprüfung ausführst und die Doku-Webseite lokal baust."
sidebar:
  order: 2
---

Die Maglev-Doku liegt in `docs-site/` im [Maglev-Repository](https://github.com/Kaos599/Maglev). Sie ist in Markdown und MDX geschrieben, mit Astro und Starlight gebaut und unter [harshdayal.dev/maglev/docs](https://harshdayal.dev/maglev/docs) veröffentlicht.

## Einen Fehler melden

Öffne ein Issue auf [GitHub](https://github.com/Kaos599/Maglev/issues) mit der Seitenadresse, dem falschen Satz und dem, was dort deiner Meinung nach stehen sollte. Ein Screenshot hilft. Wenn du die Korrektur schon kennst, kannst du direkt einen Pull Request öffnen.

## Eine Seite bearbeiten

Jede Seite hat einen Link **Seite bearbeiten**, der sie auf GitHub öffnet. Bearbeite die Datei dort und öffne einen Pull Request gegen `dev`. Halte eine Änderung auf eine Seite und einen Grund beschränkt, damit sie leicht zu prüfen ist.

## Generierte Seiten nicht bearbeiten

Manche Seiten sind generiert und beginnen mit einem Kommentar, der das Skript nennt, das sie schreibt. Deine Änderung würde beim nächsten `npm run gen` überschrieben. Bearbeite stattdessen die Quelle:

- `docs-site/data/settings-notes.yaml` für Beschreibungen, Standardwerte und Tipps zu Einstellungen
- `docs-site/data/error-notes.yaml` für Fehlermeldungen und was zu tun ist
- `docs-site/data/sites-extra.yaml` für Hinweise zu unterstützten Seiten

Andere generierte Seiten folgen der App: ihren Einstellungen, Fehlercodes, unterstützten Hosts, Tipps und Release-Hinweisen. Wenn sich die App ändert, führe `npm run gen` aus und committe das Ergebnis.

## Ton und Stil

Schreibe klares, ruhiges Deutsch zu einer Person im Präsens. Nenne Buttons und Einstellungen genau so, wie sie erscheinen, in **Fett**. Halte Sätze kurz und packe eine Idee in jeden. Sag, was passiert ist und was als Nächstes zu tun ist. Keine Ausrufezeichen, keine Marketingwörter, keine Füllwörter und kein Fachjargon wie Engine-Interna oder rohe Hashes auf Benutzerseiten. Halte rechtliche Aussagen neutral: Maglev hostet nichts, und ob ein Download legal ist, hängt vom Inhalt und deinem Land ab.

## Lokal bauen und prüfen

Du brauchst Node 22.23.4 oder neuer. Vom Wurzelverzeichnis des Repositorys:

```bash
cd docs-site
npm ci
npm run gen
npm run lint:voice
npm run build
```

- `npm ci` installiert die festgelegten Abhängigkeiten.
- `npm run gen` erzeugt die generierten Seiten neu. Führe es erneut aus, nachdem du eine Hinweisdatei geändert hast.
- `npm run lint:voice` prüft handgeschriebene Seiten auf verbotene Wörter und Stilregeln.
- `npm run build` prüft, ob die generierten Seiten aktuell sind, führt die Stilprüfung aus und baut dann die Seite und ihre Links.

`npm run dev` stellt die Seite während des Schreibens bereit, und `npm run preview` stellt die gebaute Kopie bereit. Wenn du nur Text änderst, ist `npm run lint:voice` die schnelle Prüfung.

## Zur App beitragen

Für Code-Änderungen an Maglev selbst lies [CONTRIBUTING.md](https://github.com/Kaos599/Maglev/blob/dev/CONTRIBUTING.md) und das öffentliche Handbuch, beginnend bei [handbook/README.md](https://github.com/Kaos599/Maglev/blob/dev/handbook/README.md). Es behandelt Architektur, Tests, Zustandsmaschinen und was einen Pull Request leicht zusammenführbar macht.
