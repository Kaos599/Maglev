---
title: "Übertragungen und Warteschlangen verwalten"
description: "Verstehe, was jede Übertragungskarte in Maglev zeigt, und wie du Downloads unter Android filterst, sortierst, pausierst, fortsetzt, erneut versuchst, umsortierst, einreihst und entfernst."
sidebar:
  order: 18
---

<div class="maglev-tldr">
  <strong>Kurze Antwort:</strong> Der Tab <strong>Übertragungen</strong> listet jeden Download und Torrent. Filtere, sortiere, wische, wähle aus, pausiere alle oder reihe ein, was später starten soll.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/transfers-01-empty.webp" alt="Der Tab Übertragungen nach der Einrichtung: eine leere Liste mit Link hinzufügen, Eine .torrent-Datei öffnen und den Verknüpfungen Suche und Browser." width="540" height="1200" loading="lazy" />
</figure>

Der Tab **Übertragungen** listet alles, was du hinzugefügt hast: Torrents, Link-Downloads und Debrid-Aufträge in einer Liste. Tippe auf eine Karte, um ihre Seite zu öffnen.

## Was eine Karte zeigt

Jede Karte zeigt den Namen, einen Fortschrittsbalken und eine Statuszeile.

Die linke Seite der Statuszeile sagt, was passiert, mit dem Prozentwert, solange er wichtig ist. Die rechte zeigt einen Wert: die Geschwindigkeit, solange Daten fließen, sonst wie viel angekommen ist (**320 MB von 2,1 GB**), sonst die Größe, sonst einen Bindestrich.

Der Button der Karte ist die eine Aktion, die jetzt passt: **Pausieren**, **Fortsetzen**, **Öffnen**, **Erneut versuchen**, **Weiter versuchen**, **Ordner wählen** oder **In Einstellungen ändern**. Ein Button **Abspielen** erscheint, wenn die Datei während des Downloads abgespielt werden kann.

## Was die Statuswörter bedeuten

- **Wird heruntergeladen**: Daten kommen an. Wenn Maglev weiß, wie lange noch, sagt die Zeile stattdessen **Noch 12 Min.**
- **Verbindung zu Peers**: Noch ist nichts angekommen. Wenn Peers sich verbinden, sagt sie **Mit N Peers verbunden, warte auf Daten**.
- **Warten auf Peers**: Einige Daten sind angekommen, aber jetzt kommt nichts an.
- **Fertig · Seeding**: Jede Datei ist da und wird mit anderen geteilt. Die rechte Seite zeigt die Upload-Geschwindigkeit. Geteilt wird, bis du pausierst oder ein Teilen-Limit es stoppt.
- **Pausiert**: Du hast es pausiert oder eine Regel hält es an. Die Zeile nennt den Grund: **Warten auf Wi-Fi**, **Speicher voll**, **In der Warteschlange · 3 gleichzeitig**, **Durch deinen Zeitplan pausiert**, **Teilen wartet auf Wi-Fi**. Der Button der Karte öffnet die Einstellung, die es ändert, wenn es eine gibt.
- **Fertig** oder **Fertig in 2 Min. 41 Sek.**: Der Download ist abgeschlossen.
- Eine Fehlerzeile wie **Kann gerade niemanden erreichen.** bedeutet, dass etwas schiefging. Der Button bietet den nächsten Schritt an, oft **Erneut versuchen**.

Eine Karte kann auch **Wird geprüft** sagen, während gespeicherte Dateien geprüft werden, **Info wird geholt**, während ein Magnet-Link gelesen wird, und **Dateien werden verschoben**, während fertige Dateien in deinen Ordner wandern.

## Filtern, sortieren und suchen

Die Chips sind **Alle**, **Wird heruntergeladen**, **Seeding**, **Pausiert**, **Fertig** und **Fehler**, jeweils mit einer Anzahl. Ein fertiger Torrent, dessen Dateien außerhalb von Maglev entfernt wurden, wartet unter **Pausiert**, nie unter **Fertig**, bis du ihn reparierst.

Der Sortier-Button öffnet **Sortieren nach**: **Name**, **Fortschritt**, **Download-Geschwindigkeit**, **Upload-Geschwindigkeit**, **Restzeit**, **Größe**, **Hinzugefügt am**, **Letzte Aktivität** oder **Verhältnis**, in aufsteigender oder absteigender Reihenfolge. Der Standard ist **Letzte Aktivität**, neueste zuerst. Der Such-Button filtert die Liste nach Namen.

## Pausieren, fortsetzen und entfernen

- Wische eine Karte nach rechts, um sie zu pausieren oder fortzusetzen. Das Panel bietet nur, was der Button bietet.
- Wische einen Torrent oder Link-Download nach links, um ihn aus der Liste zu entfernen. Die Dateien bleiben auf deinem Handy, und der Hinweis bietet 5 Sekunden lang **Rückgängig** (länger, wenn Androids Barrierefreiheits-Zeitlimit mehr verlangt). Ein Debrid-Auftrag öffnet stattdessen ein Entfernen-Blatt.
- Halte eine Karte lange gedrückt, um sie auszuwählen, und tippe dann auf weitere Karten. Die Kopfzeile zeigt die Anzahl, Alle auswählen und einen Schließen-Button. Die Leiste unten hat **Pausieren**, **Fortsetzen** und **Löschen**.

**Löschen** fragt, was mit den Dateien passieren soll. **Dateien behalten** entfernt die Übertragungen aus der Liste und bietet Rückgängig. **Dateien löschen** fragt erneut, zeigt die Größe und löscht sie dann endgültig von deinem Gerät. Wenn nichts heruntergeladen wurde, bietet es nur **Entfernen**. Ein Debrid-Auftrag verlässt auch den Dienst, hat also kein Rückgängig.

Schalte Wischen unter **Einstellungen → Darstellung → Wischen zum Pausieren oder Entfernen** aus. Screenreader bekommen die Aktionen der Karte weiterhin, einschließlich Entfernen.

## Abgeschlossene leeren und das Menü

Beim Filter **Fertig** erscheint ein Button **Fertiggestellt leeren** neben der Anzahl fertiger Übertragungen. Das Menü **Mehr** hat auch **Fertiggestellt leeren…**. Fertige Übertragungen verlassen die Liste, alles, was noch teilt, wird gestoppt, und die Dateien bleiben auf deinem Gerät.

Dasselbe Menü enthält:

- **Download-Ordner öffnen**: zeigt deine Downloads in der Dateien-App.
- **Alle pausieren** und **Alle fortsetzen**: dieselben Steuerungen wie in der Benachrichtigung. **Alle fortsetzen** lässt die Zeilen **Nicht gestartet** in Ruhe; ihre Gruppe hat **Alle starten**.
- **Versteckte Nachrichten anzeigen (N)**: Wische eine Nachricht auf der Leiste über der Liste weg, um sie zu verstecken, und dies holt die versteckten zurück.

## Die Warteschlange

**Zur Warteschlange hinzufügen** fügt einen Download hinzu, ohne ihn zu starten. Er wartet pausiert und als nicht gestartet markiert, und ein Hinweis mit **Anzeigen** bringt dich zu Übertragungen.

Nicht gestartete Zeilen stehen oben unter **Nicht gestartet · N**. **Alle starten** startet sie eins nach dem anderen in der angezeigten Reihenfolge und berichtet, was passiert ist: **3 gestartet.**, **2 warten auf freien Speicher.**, **1 konnte nicht gestartet werden.**

Die Warteschlange ist getrennt von **Aktive Downloads** unter **Einstellungen → Geschwindigkeit und Teilen**, der Zahl gleichzeitiger Übertragungen. Zusätzliche zeigen **In der Warteschlange · 3 gleichzeitig** und starten von selbst, wenn ein Platz frei wird. Eine Zeile unter **Nicht gestartet** wartet auf dich, nicht auf einen Platz.
