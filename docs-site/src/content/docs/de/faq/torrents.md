---
title: "FAQ zu Torrents und Magnet-Links"
description: "Klare Antworten zu Torrent-Legalität, Privatsphäre, Seeding, Peers und Trackern, Tempolimits und warum Torrents oder Magnet-Links in Maglev hängen."
sidebar:
  order: 4
---

## Ist Torrenting legal?

Das hängt vom Inhalt und vom Recht in deinem Land ab. Eine Datei über BitTorrent zu teilen ist an vielen Orten legal, wenn du das Recht dazu hast, und illegal, wenn der Inhalt urheberrechtlich geschützt ist und du keine Erlaubnis hast. Maglev hostet, speichert oder teilt keine Inhalte: Es ist ein Torrent-Client auf deinem Handy, und du entscheidest, was du hinzufügst. Wenn du unsicher bist, prüfe die Regeln, die bei dir gelten.

## Wer kann meine IP-Adresse sehen?

Wie bei jedem Torrent-Client sehen die Peers, mit denen du verbunden bist, die Tracker und das DHT-Netzwerk deine IP-Adresse und welchen Torrent du herunterlädst oder teilst. Wenn du das nicht willst, nutze ein VPN: **Einstellungen → Netzwerk → Nur über VPN herunterladen** pausiert Downloads, solange kein VPN verbunden ist. Ist unter **Einstellungen → Debrid-Dienste** ein Debrid-Dienst eingeschaltet, lädt der Dienst den Torrent für dich herunter, sodass Peers seine Adresse sehen, während der Dienst den Torrent und dein Konto sieht.

## Lädt Maglev hoch?

Ja. Ein laufender Torrent tauscht Teile mit Peers aus, und ein fertiger Torrent teilt standardmäßig weiter (Seeding). Maglev teilt nur die Dateien des Torrents, nichts anderes auf deinem Handy. Um das zu beenden, schalte **Nach Abschluss stoppen** unter **Einstellungen → Geschwindigkeit und Teilen** oder im ⋮-Menü des Torrents ein, oder lege **Teilen, bis ich das N-Fache der Größe hochgeladen habe** oder **Höchstens so lange teilen** fest. **Über mobile Daten teilen** ist standardmäßig aus, daher wartet das Teilen über mobile Daten auf Wi-Fi.

## Was sind Peers, Seeder und Tracker?

**Peers** sind andere Leute, die denselben Torrent teilen oder herunterladen. Ein **Seeder** hat die vollständige Datei. Ein **Tracker** ist ein Server, der Peers hilft, sich zu finden, und **DHT** oder **Lokale Peer-Erkennung** finden Peers auch ohne ihn. Der Tab **Peers & Tracker** des Torrents zeigt, mit wem du verbunden bist, und dort kannst du einen Tracker hinzufügen. Bei einem Torrent ohne Seeder kann dir niemand die vollständige Datei senden.

## Warum startet ein Torrent nie?

Ein Torrent braucht jemanden, der ihn teilt. Ohne Seeder oder Peers wartet er, und ein Magnet-Link zeigt nach zwei Minuten **Noch hat niemand die Dateiliste gesendet**.

- Eine Regel kann ihn aufhalten: **Nur Wi-Fi**, **Nur über VPN herunterladen**, Akku, Laden oder ein Zeitplan. Die Karte hat **Trotzdem fortsetzen**.
- Er wartet vielleicht in der Warteschlange: **Aktive Downloads** legt fest, wie viele gleichzeitig laufen.
- **Einstellungen → Netzwerk → Erweitert** enthält **DHT**, **UPnP** und den **Eingehenden Port**.

[Fehlermeldungen für Torrents](/maglev/docs/errors/torrents#metadata-timeout) behandeln diese Fälle.

## Begrenzt Maglev die Geschwindigkeit?

Maglev startet ohne Geschwindigkeitslimit. Unter **Einstellungen → Geschwindigkeit und Teilen** kannst du **Download-Limit** und **Upload-Limit** festlegen (von 0,1 bis 1000 MB/s oder **Kein Limit**), außerdem **Verbindungen pro Torrent**, **Aktive Downloads** und **Gleichzeitiges Teilen**. Das ⋮-Menü eines Torrents hat sein eigenes **Geschwindigkeitslimit**, und eine Zeitplan-Regel kann zu bestimmten Zeiten Downloads pausieren oder die Geschwindigkeit begrenzen. Bleiben die Geschwindigkeiten niedrig, obwohl kein Limit gesetzt ist, sind meist wenige Seeder oder eine schwache Verbindung die Ursache. Siehe [Geschwindigkeit, Warteschlange und Teilen](/maglev/docs/guides/speed-and-seeding).

## Kann ich einen Magnet-Link ohne .torrent-Datei nutzen?

Ja. Ein Magnet-Link sagt Maglev, welchen Torrent es suchen soll, und Maglev holt die Dateiliste von Peers, bevor du Dateien auswählst. Füge ihn unter **Übertragungen → +** ein, oder tippe ihn an bzw. teile ihn, und wähle dann die Dateien, sobald sie erscheinen. Antwortet kein Peer rechtzeitig, bietet Maglev an, ihn trotzdem hinzuzufügen und weiterzusuchen, oder du versuchst stattdessen die `.torrent`-Datei der Seite. Du brauchst keine `.torrent`-Datei zum Starten.
