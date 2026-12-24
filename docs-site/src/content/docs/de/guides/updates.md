---
title: "Maglev und die Video-Unterstützung aktualisieren"
description: "Aktualisiere die Maglev-App, die yt-dlp-Video-Unterstützung und Listen, prüfe signierte Releases und steuere die automatischen Update-Prüfungen."
sidebar:
  order: 25
---

<div class="maglev-tldr">
  <strong>Kurze Antwort:</strong> Unter <strong>Einstellungen → Updates</strong> findest du App-Updates, die Video-Unterstützung und die Listen. Prüfe jetzt, oder lass Maglev einmal am Tag prüfen.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/updates-01-app.webp" alt="Einstellungen für Updates: App-Version 1.7, Nach Updates suchen (aktuell), die drei Update-Modi mit ausgewähltem Download über Wi-Fi und die Schalter für die automatische Prüfung." width="540" height="1200" loading="lazy" />
</figure>

Maglev aktualisiert sich auf drei getrennten Wegen. Jeder hat seine eigene Zeile unter **Einstellungen → Updates**.

## Die App

- **App-Version** zeigt, was du verwendest.
- **Nach Updates suchen** sucht jetzt nach einer neueren Version.
- **Wenn ein Update gefunden wird** legt fest, was als Nächstes passiert: **Mir sagen**, **Über Wi-Fi herunterladen, dann fragen** oder **Automatisch installieren**.
- **Automatisch prüfen** lässt Maglev einmal am Tag prüfen, auch wenn es geschlossen ist.
- **Auf anderem Weg nach Updates suchen** nutzt GitHub direkt, wenn die signierten Update-Informationen nicht geprüft werden können. Maglev prüft die Datei trotzdem vor der Installation, und du bestätigst sie.
- **Neue Funktionen nach Updates anzeigen** schaltet das kurze Fenster Was ist neu ein oder aus.

Updates sind signiert und geprüft. Wenn Android fragt, ob Maglev Apps installieren darf, erlaube es für diese Quelle: Maglev installiert nur, was es heruntergeladen und geprüft hat.

Installiere Maglev nur von [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) oder [harshdayal.dev/maglev](https://harshdayal.dev/maglev). Eine Kopie, die jemand anderes gebaut hat, kann sich nicht selbst aktualisieren, und die Updates-Seite sagt das mit einem Link zu GitHub.

## Video-Unterstützung

Videoseiten ändern ihre Seiten ständig, deshalb aktualisiert Maglev seine Video-Unterstützung (yt-dlp) getrennt:

1. Öffne **Einstellungen → Videoseiten**.
2. **Jetzt prüfen** sucht eine neuere Video-Unterstützung und **Jetzt aktualisieren** installiert sie.

Automatische Updates nutzen nur Wi-Fi. **Über mobile Daten aktualisieren** erlaubt ihnen auch dein Datenvolumen, und ein manuelles Jetzt aktualisieren kann mobile Daten nutzen, weil du es ausgelöst hast.

## Listen

Werbeblocklisten, Suchquellen und Tracker sind heruntergeladene Dateien, sie aktualisieren sich also ohne App-Update:

- **Listen automatisch aktualisieren** schaltet die tägliche Prüfung ein oder aus.
- **Filterlisten** zeigt, wann sie zuletzt aktualisiert wurden. **Jetzt aktualisieren** erneuert sie.
- **Suchquellen und Tracker** macht dasselbe für die Torrent-Suche.

Eine Liste, die nicht heruntergeladen werden kann, wird später erneut versucht, und eine kaputte Liste wird nie angewendet: Maglev behält die letzte funktionierende.
