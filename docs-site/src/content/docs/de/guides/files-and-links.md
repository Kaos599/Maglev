---
title: "Dateien, Links und Stapel"
description: "Lade direkte HTTP-Dateien herunter, erneuere abgelaufene Links, speichere Cloud-Freigabelinks und reihe mehrere Downloads mit Pause und Fortsetzen ein."
sidebar:
  order: 5
---

<div class="maglev-tldr">
  <strong>Kurze Antwort:</strong> Füge einen direkten Dateilink oder einen öffentlichen Freigabelink von Google Drive, OneDrive, SharePoint oder MediaFire ein, und Maglev lädt ihn in Teilen herunter, mit Pause, Fortsetzen und erneutem Versuch.
</div>

Maglev behandelt gewöhnliche Dateilinks neben Videoseiten und Torrents. Wenn du einen direkten Download-Link einfügst oder antippst, lädt Maglev ihn in mehreren Teilen herunter, wenn der Server das Fortsetzen unterstützt, und pausiert oder versucht es automatisch erneut, wenn deine Verbindung abbricht.

## Teile

**Teile** gibt an, wie viele Stücke Maglev gleichzeitig für einen Link herunterlädt. Es erscheint auf dem Hinzufügen-Bildschirm für einen Dateilink und startet mit deinem Standard aus **Einstellungen → Hinzufügen und Abschließen → Teile pro Download**. Tippe auf **Ändern**, um nur für diesen Download eine andere Zahl zu wählen; dein Standard bleibt, wie er ist.

Manche Downloads zeigen einen Teil, und die Zeile sagt, warum: **Größe unbekannt**, **kleine Datei** oder **dieser Server kann nicht sicher aufgeteilt werden**. Maglev wählt dort absichtlich einen Teil, weil eine Aufteilung dir eine kaputte Datei geben könnte.

## Abgelaufene oder kaputte Links

Temporäre Download-Links (üblich bei Filehostern und Cloud-Laufwerken) laufen nach kurzer Zeit ab. Wenn ein Download mit der Meldung über einen abgelaufenen Link pausiert, öffne den Bildschirm mit den Details der Übertragung:

- Tippe auf **Link aktualisieren**, um einen frischen Link einzufügen und den bereits heruntergeladenen Fortschritt zu behalten.
- Tippe auf **Neu starten**, wenn sich die Datei auf dem Server geändert hat und einen sauberen Download braucht.

## Cloud-Freigabelinks

Maglev erkennt öffentliche Freigabelinks von **Google Drive**, **OneDrive**, **SharePoint** und **MediaFire**. Sie werden direkt heruntergeladen. Bei einer privaten Datei, einem Link, der eine Anmeldung braucht, oder einer Freigabe mit Ratenlimit öffnest du den Link in deinem Browser und lädst von dort herunter.

## Viele Links auf einmal hinzufügen

Übertragungen → + liest eine eingefügte Liste oder eine `.txt`-Datei, lässt dich auf einem Prüf-Bildschirm ankreuzen, was du willst, und fügt alles auf einmal hinzu. Die vollständige Anleitung steht unter [Viele Links auf einmal hinzufügen](/maglev/docs/guides/multiple-links).

Mehr zu Fehlern bei direkten Links findest du unter [Fehlermeldungen bei Links und Dateien](/maglev/docs/errors/links-and-files).
