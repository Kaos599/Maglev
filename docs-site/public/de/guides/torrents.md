# Torrents und Magnet-Links

_Was Magnet-Links und .torrent-Dateien sind, wie du in Maglev vor dem Download einzelne Dateien auswählst und wie du Seeding und Teilen steuerst._

**Kurze Antwort:** Tippe auf einen Magnet-Link oder eine .torrent-Datei (oder teile sie an Maglev), hake nur die gewünschten Dateien an und tippe auf **Herunterladen**.

## Was ist ein Torrent oder Magnet-Link?

Ein **Torrent** lädt eine Datei von anderen Leuten herunter, die sie schon haben (**Peers**), statt von einer zentralen Webseite. Ein **Magnet-Link** ist ein kurzer Link, der Maglev sagt, welchen Torrent es suchen soll. Maglev hostet keine Dateien; ob ein Download legal ist, hängt vom Inhalt und von deinem Land ab.

## Einen Torrent hinzufügen

1. Tippe irgendwo auf einen Magnet-Link oder eine `.torrent`-Datei oder teile sie an **Maglev**.
2. Warte bei einem Magnet-Link kurz, bis die Dateiliste geladen ist.
3. Hake nur die Dateien an, die du speichern willst.
4. Prüfe den Zielordner und tippe auf **Herunterladen**.

Du kannst auch **Übertragungen → +** öffnen, um einen Magnet-Link einzufügen oder eine auf deinem Handy gespeicherte `.torrent`-Datei auszuwählen.

## Einen Torrent verwalten

Tippe in **Übertragungen** auf einen abgeschlossenen Torrent, um direkt seine Dateien zu öffnen. Bei einem aktiven oder pausierten Torrent siehst du nach dem Öffnen:

- **Dateien:** Fortschritt je Datei und was ausgewählt ist.
- **Peers** und **Tracker:** mit wem du verbunden bist und der Status der Tracker.
- **Teile:** welche Teile der Datei angekommen sind.
- **Erneut prüfen:** prüft die Dateien im Speicher, wenn etwas verschoben wurde oder falsch aussieht.
- **Magnet kopieren:** kopiert den Magnet-Link in die Zwischenablage.

## Mobile Daten und Teilen steuern

- Schalte **Nach Abschluss stoppen** ein oder begrenze die Upload-Geschwindigkeit unter [Geschwindigkeit und Teilen](/maglev/docs/settings#speed).
- Schalte **Nur über VPN herunterladen** oder **Nur Wi-Fi** unter [Netzwerk](/maglev/docs/settings#network) ein.
- Stelle Ports, DHT und Verschlüsselung unter [Erweitertes Netzwerk](/maglev/docs/settings#advanced-network) ein.

Kennst du eines dieser Wörter nicht? Sieh im [Glossar](/maglev/docs/reference/glossary) nach.

## Warum hängt mein Torrent?

Ein Torrent hängt, wenn niemand zum Herunterladen da ist, eine Regel ihn aufhält oder er an der Reihe wartet. Maglev zeigt das in der Zeile oder auf der Seite des Torrents: Niemand teilt, Warten auf Wi-Fi, In der Warteschlange, Speicher voll oder Deine Entscheidung nötig.

- **Verbindung zu Peers oder Warten auf Peers:** Es kommen noch keine Daten. Ein Torrent braucht mindestens eine Person, die ihn teilt, also lass ihn laufen oder versuche eine andere Kopie.
- **Niemand teilt:** Kein Peer hat die Dateien, oder ein Magnet-Link hat niemanden gefunden, der seine Dateiliste sendet. Lass ihn laufen und lege unter **Einstellungen → Geschwindigkeit und Teilen → Hängenden Torrent stoppen nach** fest, wie lange Maglev wartet. Manche Angebote werden nicht mehr geteilt; die Seite der Website oder die `.torrent`-Datei funktioniert vielleicht noch.
- **In der Warteschlange:** Es laufen nur **Aktive Downloads** gleichzeitig (standardmäßig 3). Warte, oder erhöhe die Zahl unter **Einstellungen → Geschwindigkeit und Teilen**.
- **Warten auf Wi-Fi, VPN, Ladegerät, Akku oder deinen Zeitplan:** Die Zeile nennt die Regel. Ändere sie unter **Einstellungen → Netzwerk**, **Energie** oder **Zeitplan**, oder tippe auf **Trotzdem fortsetzen**, wenn es angeboten wird.
- **Speicher voll:** Gib Speicher frei und setze dann fort.
- **Deine Entscheidung nötig oder Dateien geändert:** Öffne den Torrent und tippe auf **Erneut prüfen**, oder wähle den Ordner neu.
- **Dateien werden geprüft oder Dateien werden verschoben:** Maglev arbeitet; der Balken zeigt den Fortschritt.

Ein ausgefallener Tracker stoppt einen Torrent nicht allein: DHT und andere Tracker können weiterhin Peers finden, und der Tab **Tracker** zeigt den Status jedes einzelnen.

## Wo werden meine Torrent-Dateien gespeichert?

Torrents landen im selben Download-Ordner wie alles andere: standardmäßig `Download/Maglev`, und wenn **Nach Typ sortieren** an ist, kommt ein Typordner dazu. Ein Torrent mit mehreren Dateien bekommt einen eigenen Ordner nach seinem Namen, und die größte angehakte Datei bestimmt den Typordner.

Die Zeile Speichern unter bei **Torrent hinzufügen** zeigt das genaue Ziel, bevor du auf **Herunterladen** tippst. Später kannst du den Torrent in **Übertragungen** öffnen; seine Seite zeigt den Ordner mit **Ordner öffnen**. **Einstellungen → Speicher** ändert den Standardordner, und ein Ordner, den du für einen einzelnen Torrent wählst, wird genau so verwendet.

## Wenn es nicht weitergeht

Torrents brauchen mindestens eine Person, die die Dateien teilt. Wenn ein Torrent nie startet oder seine Dateien verliert, sieh unter [Fehlermeldungen für Torrents](/maglev/docs/errors/torrents) oder [Häufige Probleme](/maglev/docs/troubleshooting/common-problems) nach.
