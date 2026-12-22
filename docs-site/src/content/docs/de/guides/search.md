---
title: "Torrent-Quellen durchsuchen"
description: "Durchsuche Torrent-Quellen, die du in Maglev einschaltest, sortiere und filtere Ergebnisse nach Größe oder Seedern und verbinde optional deinen eigenen Jackett- oder Prowlarr-Server."
sidebar:
  order: 12
---

<div class="maglev-tldr">
  <strong>Kurze Antwort:</strong> Gib einen Titel im Tab <strong>Suche</strong> ein. Maglev fragt jede Quelle, die du eingeschaltet hast, und führt die Ergebnisse zusammen.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/search-01-empty.webp" alt="Der Tab Suche: das Namensfeld, die Chips Alle, Filme, Serien, Anime und Musik sowie 6 Quellen gleichzeitig durchsuchen mit Quellen hinzufügen." width="540" height="1200" loading="lazy" />
</figure>

Der Tab **Suche** durchsucht die Torrent-Quellen, die du unter **Einstellungen → Suchquellen** eingeschaltet hast.

## Suchen und filtern

Gib einen Titel ein und suche. Über den Ergebnissen siehst du, wie viele gefunden wurden, und eine Zeile zu den Quellen.

- **Beste Übereinstimmung** (Standard) stellt Ergebnisse vorn, die jedes getippte Wort enthalten, danach die am meisten geteilten.
- **Am meisten geteilt** sortiert nach Seedern.
- Der Größenregler verbirgt Ergebnisse, die zu klein oder zu groß sind, und **Benutzerdefinierte Größe** erlaubt einen genauen Bereich wie 1,5 GB bis 4 GB.
- **Torrents verbergen, die niemand teilt** entfernt Ergebnisse mit null Seedern.
- **Zurücksetzen** stellt die Standardsortierung wieder her.

Tippe auf ein Ergebnis, um **Torrent hinzufügen** mit seiner Dateiliste zu öffnen, oder nutze sein Menü, um den Magnet zu kopieren oder zu teilen, ohne ihn hinzuzufügen.

## Quellen

- **Erwachsenenquellen anzeigen** hält 18+-Quellen verborgen, bis du es einschaltest. Ihre Ergebnisse erscheinen dann unter dem Chip **Erwachsene**; **Erwachsenenergebnisse in Alle einschließen** mischt sie in normale Ergebnisse.
- **Vor riskanten Quellen warnen** markiert Ergebnisse von Quellen, die für schlechte Uploads bekannt sind.
- Eine Quelle, die wiederholt fehlschlägt, ruht ein paar Minuten und bremst die Suche nicht mehr.
- **Roboter-Prüfungen vergessen** vergisst die „Ich bin kein Roboter“-Prüfungen, die sich eine Seite gemerkt hat.
- Kostenlose Bücher von Project Gutenberg und Hörbücher von LibriVox sind ebenfalls Quellen. Sie öffnen als normale Datei-Downloads, nicht als Torrents.

## Jackett und Prowlarr

Wenn du deinen eigenen Indexer betreibst, füge seine Torznab-Adresse unter **Einstellungen → Suchquellen** hinzu. Seine Ergebnisse erscheinen neben den öffentlichen.

## Quellen aktualisieren sich selbst

Die Quellenliste ist signiert und wird ohne App-Update aktualisiert. Prüfe die Zeit unter **Einstellungen → Updates → Suchquellen und Tracker**, oder tippe darauf, um jetzt zu prüfen.

## Warum gibt es keine Ergebnisse?

Die meisten leeren Suchen liegen an Quellen, Filtern oder der Wortwahl: Eine Quelle, die aus ist oder nicht geantwortet hat, kann nichts liefern, und Größen-, Seeder- und Quellenfilter können verbergen, was angekommen ist. Lies die Quellenzeile unter der Zahl und lockere dann die Filter oder schalte mehr Quellen ein.

- Versuche weniger, kürzere Wörter.
- Schalte mehr Quellen ein.
- Prüfe die Quellenzeile: Eine Seite, die nicht geantwortet hat, wird dort mit ihrem Grund genannt. Tippe darauf, um zu sehen, welche Quellen fehlgeschlagen sind und warum (keine Verbindung, keine rechtzeitige Antwort, eine Bot-Prüfung oder eine schnelle Prüfung nötig).
- Erhöhe **Auf langsame Quellen warten** unter **Einstellungen → Suchquellen**, wenn eine langsame Seite immer wieder Zeitüberschreitungen hat.
- Erwachsenenergebnisse brauchen **Erwachsenenquellen anzeigen** an und dann den Chip **Erwachsene** oder **Erwachsenenergebnisse in Alle einschließen**.
- Leere den Größenbereich und den Quellenfilter und schalte **Torrents verbergen, die niemand teilt** unter **Sortieren und filtern** aus.
- **Nur vertrauenswürdige Uploader** verbirgt gewöhnliche Uploads auf The Pirate Bay; schalte es unter **Einstellungen → Suchquellen** aus, um sie zu sehen.
- Wähle **Alle**, wenn der Kategorie-Chip (Filme, Serien, Anime, Musik) keine Quelle hat, die ihn abdeckt.
