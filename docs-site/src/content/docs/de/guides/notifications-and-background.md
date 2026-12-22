---
title: "Benachrichtigungen und Betrieb im Hintergrund"
description: "Lass Downloads mit ausgeschaltetem Bildschirm weiterlaufen, wähle das Aussehen von Benachrichtigungen und nutze die Steuerung in Benachrichtigung und Schnelleinstellungen."
sidebar:
  order: 20
---

Maglev führt Downloads in einem Vordergrunddienst mit einer dauerhaften Benachrichtigung aus. Android verlangt diese Benachrichtigung, damit die Arbeit weiterläuft, wenn du die App verlässt oder den Bildschirm ausschaltest.

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/notifications-and-background-01.webp" alt="Benachrichtigungseinstellungen: eine Vorschau des Sammelhinweises mit Alle pausieren und Maglev stoppen, die Auswahl Eine Zusammenfassung und Eine pro Download, Eigene Benachrichtigung für große Downloads, Hinweise bei fertigem Download und Live-Fortschritt in der Statusleiste." width="540" height="1200" loading="lazy" />
</figure>
## Aussehen von Benachrichtigungen wählen

Öffne **Einstellungen → Benachrichtigungen**:

- **Aussehen von Downloads in Benachrichtigungen**: **Eine Zusammenfassung** packt alles in eine Benachrichtigung mit einem Fortschrittsbalken. **Eine pro Download** gibt jedem Download einen eigenen Balken mit Pausieren und Abbrechen, für bis zu fünf.
- **Eigene Benachrichtigung für große Downloads**: Downloads über 1 GB bekommen eine eigene Benachrichtigung, wenn du Eine Zusammenfassung nutzt.
- **Hinweise bei fertigem Download**: öffnet Androids Benachrichtigungseinstellungen für Ton und Banner bei fertigem Download.
- **Live-Fortschritt in der Statusleiste** (Android 16 und neuer): öffnet Androids Einstellungen für Live-Updates.

Die Vorschau auf dem Bildschirm zeigt jede Auswahl so, wie sie aussehen wird.

## Steuerung in der Benachrichtigung

Die dauerhafte Benachrichtigung hat bis zu drei Aktionen:

- **Alle pausieren** hält jede laufende Übertragung an.
- **Alle fortsetzen** startet die Übertragungen, die Alle pausieren gestoppt hat. Ein Download, den du selbst pausiert hast, bleibt pausiert.
- **Boost-Modus beenden** erscheint, während Boost läuft.
- **Maglev stoppen** beendet die Hintergrundarbeit, bis du die App wieder öffnest.

Die Schnelleinstellungen-Kachel macht dasselbe mit einem Tippen: alle pausieren, während etwas läuft, alle fortsetzen, während pausiert ist, oder Maglev öffnen, wenn nichts läuft.

## Downloads am Laufen halten

Wenn Downloads bei ausgeschaltetem Bildschirm stoppen:

1. Erlaube Benachrichtigungen für Maglev. Ohne sie kann Android die Hintergrundarbeit früher stoppen.
2. Öffne Androids **Einstellungen → Apps → Maglev → Akku** und stelle es auf **Uneingeschränkt**.
3. Wenn der Hersteller deines Handys einen eigenen App-Killer hinzufügt, sieh ihn auf [dontkillmyapp.com](https://dontkillmyapp.com) nach.
4. Prüfe, dass keine Pausierregel die Übertragung anhält (Nur Wi-Fi, Nur VPN, Akku, Zeitplan).

Maglev aus dem letzten Apps-Bildschirm wegzuwischen stoppt aktive Downloads nicht. **Maglev stoppen** tut das. Die vollständige Checkliste steht unter [Downloads stoppen im Hintergrund](/maglev/docs/troubleshooting/background).

## Nach einem Neustart

**Nach Neustart fortsetzen** unter **Einstellungen → Hinzufügen und Abschließen** entscheidet, ob Maglev Downloads nach einem Neustart deines Handys wieder aufnimmt. **Schließen, wenn fertig** lässt Maglev sich selbst beenden, wenn alles abgeschlossen ist.
