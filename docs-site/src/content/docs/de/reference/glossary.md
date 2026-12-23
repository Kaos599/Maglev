---
title: "Glossar der Maglev-Begriffe"
description: "Verständliche Erklärungen für Begriffe in Maglev und seiner Dokumentation, darunter Magnet-Links, Seeder, Peers, HLS-Streams, SAF und Debrid."
sidebar:
  order: 2
---

Kurze, verständliche Bedeutungen für Begriffe, die dir in Maglev begegnen können.

## Downloads und Übertragungen

- **Übertragung:** Jeder Download oder Torrent, der im Tab Übertragungen erscheint.
- **Download:** Eine Datei, die aus einem Link gespeichert wird: ein Video, ein Song, ein Foto, ein Dokument oder ein Installationsprogramm.
- **Torrent:** Eine Datei, die direkt unter Leuten geteilt wird, statt von einem Server zu kommen.
- **Magnet-Link:** Ein kurzer Link, der mit `magnet:` beginnt und Maglev sagt, welchen Torrent es finden soll.
- **Stream:** Video, das in kleinen Stücken gesendet wird, etwa HLS oder DASH. Maglev speichert die Stücke als eine Datei.
- **Boost:** Ein Modus, der Wi-Fi und mobile Daten zusammen für einen Download nutzt, mit einem Tageslimit für mobile Daten.

## Teilen und Peers

- **Peers:** Andere Leute, die gerade denselben Torrent teilen oder herunterladen.
- **Seeder:** Ein Peer mit der vollständigen Datei. Ein Torrent ohne Seeder kann ewig warten.
- **Seeding (Teilen):** Das Hochladen von Teilen eines fertigen Torrents, damit andere ihn herunterladen können. **Nach Abschluss stoppen** schaltet es aus.
- **Tracker:** Ein Server, der Peers für einen Torrent hilft, sich zu finden.
- **DHT:** Ein Weg für Torrents, Peers ohne Tracker-Server zu finden.

## Video

- **Video-Unterstützung (yt-dlp):** Der eingebaute Leser, der Links zu öffentlichen Video- und Audioseiten in herunterladbare Dateien verwandelt. Maglev aktualisiert ihn automatisch über Wi-Fi.
- **DRM (geschütztes Video):** Digitale Schlösser, mit denen Streaming-Dienste Videos schützen. Maglev respektiert sie.

## Dateien und Speicher

- **FAT32:** Ein älteres SD-Karten-Format, das keine einzelne Datei größer als 4 GB speichern kann.
- **SAF-Ordner:** Ein Ordner, den du mit Androids Ordnerauswahl gewählt hast. Maglev kopiert vielleicht jede fertige Datei hinein.

## Dienste und Browser

- **Debrid:** Ein optionaler kostenpflichtiger Cloud-Dienst, der einen Torrent für dich herunterlädt und Maglev einen direkten Download-Link gibt.
- **Filterliste:** Eine Liste von Regeln, mit denen der Browser von Maglev Werbung, Tracker und Pop-ups blockiert.
- **Beobachtung:** Eine gespeicherte Suche, die Maglev wieder nach einem Zeitplan prüft.
- **Feed:** Eine RSS- oder Atom-Adresse, der Maglev folgt, um neue Einträge nach Regel hinzuzufügen.
- **Jackett / Prowlarr:** Dein eigener Indexer, den Maglev neben seinen öffentlichen Quellen durchsuchen kann.
