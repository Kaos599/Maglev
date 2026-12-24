---
title: "Geschwindigkeit, Warteschlange und Teilen"
description: "Lege Download- und Upload-Limits, Verbindungen pro Torrent, aktive Übertragungen und automatische Regeln fest, wann Torrents aufhören zu teilen."
sidebar:
  order: 15
---

<div class="maglev-tldr">
  <strong>Kurze Antwort:</strong> <strong>Einstellungen → Geschwindigkeit und Teilen</strong> legt Geschwindigkeitslimits, die Zahl gleichzeitiger Übertragungen und das Ende des Teilens eines Torrents fest.
</div>

Die Geschwindigkeit von Torrents und Links hängt von deiner Verbindung, den Leuten, die die Datei teilen, und Maglevs eigenen Einstellungen ab. Die Einstellungen dafür stehen unter **Einstellungen → Geschwindigkeit und Teilen** und **Einstellungen → Netzwerk**.

## Geschwindigkeit

- **Download-Limit** und **Upload-Limit** begrenzen, wie schnell Maglev sein darf. Wähle eine Zahl oder **Unbegrenzt**.
- **Verbindungen pro Torrent** ist, wie viele Peers ein Torrent verbinden darf. Mehr kann bei einem stark genutzten Torrent helfen und kostet mehr Akku.

Ein Geschwindigkeitslimit gilt für alles. Für einen einzelnen Link-Download kannst du auch ein Limit in seinem eigenen Blatt setzen.

## Warteschlange

- **Aktive Downloads** ist, wie viele Torrents gleichzeitig laufen. Zusätzliche warten in der Warteschlange.
- **Gleichzeitig teilen** ist, wie viele fertige Torrents gleichzeitig teilen dürfen.
- **Hängenden Torrent aufgeben nach** gibt den Platz eines Torrents frei, der niemanden findet. Er zeigt „Niemand teilt das noch“ mit **Weiter versuchen**.
- **Nach Abschluss stoppen** stoppt einen fertigen Torrent, statt ihn zu teilen.
- **Teilen, bis ich das N-Fache der Größe hochgeladen habe** und **Höchstens teilen für** beenden das Teilen bei einem gewählten Verhältnis oder einer gewählten Zeit.

Das eigene ⋮-Menü eines Torrents kann diese Einstellungen für diesen Torrent überschreiben.

## Seeding und mobile Daten

Seeding bedeutet, die Teile, die du schon hast, an andere Leute hochzuladen. Es nutzt deinen Upload und auf mobilen Daten dein Datenvolumen. **Auf mobilen Daten teilen** unter **Einstellungen → Netzwerk** entscheidet, ob es darf. **Nur Wi-Fi** und **Nur über VPN herunterladen** halten Übertragungen ebenfalls an; ihre Karten sagen, welche Regel sie anhält, und bieten **Trotzdem fortsetzen**.

## Peers, Tracker und Ports

- **Peers** sind andere Leute mit der Datei. **Seeder** haben sie ganz.
- **Tracker** helfen Peers, sich zu finden. **DHT** und **Lokale Peer-Erkennung** finden sie ohne Tracker.
- **Eingehender Port**, **UPnP**, Verschlüsselung und die IP-Blockliste stehen unter **Einstellungen → Netzwerk → Erweitert**. Änderungen daran bitten dich, den Downloader neu zu starten.

## Schneller machen

1. Wenige Seeder: Öffne den Torrent und prüfe seine Peers und Tracker.
2. Eine Pausierregel: Suche eine Karte, die erklärt, warum er angehalten wird.
3. Ein Geschwindigkeitslimit oder zu viele aktive Downloads.
4. Wi-Fi- oder VPN-Bedingungen oder eine schwache Verbindung.
5. Die Quelle selbst ist langsam. Versuche ein anderes Ergebnis.
