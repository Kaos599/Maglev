---
title: "Einstellungen sichern und wiederherstellen"
description: "Exportiere deine Maglev-Einstellungen, Lesezeichen, gespeicherten Ordner, Feeds und Quellenlisten in eine Backup-Datei und wähle, was du auf einem neuen Handy wiederherstellst."
sidebar:
  order: 26
---

<div class="maglev-tldr">
  <strong>Kurze Antwort:</strong> <strong>Einstellungen → Backup und Wiederherstellung → Backup exportieren</strong> speichert deine Einrichtung in einer Datei. Beim Wiederherstellen wählst du, was zurückkommt.
</div>

Ein Backup ist eine Datei mit deiner Maglev-Einrichtung, damit ein neues Handy nicht bei null anfängt.

## Backup erstellen

1. Öffne **Einstellungen → Backup und Wiederherstellung**.
2. Tippe auf **Backup exportieren**.
3. Wähle, wo die Datei gespeichert werden soll.

**Statistiken einschließen** fügt deinen Download-Verlauf zur Datei hinzu. Statistiken enthalten die Namen dessen, was du heruntergeladen hast, und die Seiten, von denen es kam, lass es also aus, wenn du diese Datei nicht teilen möchtest.

Der Bildschirm merkt sich, wann du zuletzt eins erstellt hast („Letztes Backup vor 2 T.“), und zeigt „Noch kein Backup“, bis du eins erstellst.

## Backup wiederherstellen

1. Tippe auf **Aus Backup wiederherstellen** und wähle die Datei.
2. Maglev zeigt, was die Datei enthält und wie viel von jedem Teil.
3. Schalte unter **Was wiederherstellen** alles aus, was du nicht willst: **Einstellungen**, **Suchquellen**, **Feeds, Regeln und beobachtete Titel**, **Zeitplan**, **Assistent**, **Torrents**, **Downloads** und **Statistiken**, falls die Datei sie enthält.
4. Tippe auf **Wiederherstellen**.

Das Wiederherstellen von Einstellungen ersetzt die Einstellungen auf diesem Handy, daher fragt Maglev zuerst **Einstellungen ersetzen?**. Lesezeichen werden deinen hinzugefügt, statt dich zu ersetzen. Torrents und Downloads werden pausiert hinzugefügt, und da die Dateien selbst nicht im Backup sind, prüft Maglev zuerst den gespeicherten Ordner.

## Was auf deinem Handy bleibt

Ein Backup enthält deine Einrichtung, nicht deine Geheimnisse. Passwörter, API-Schlüssel und Tokens bleiben auf dem Handy. Heruntergeladene Dateien, Browserverlauf, Chatverlauf und das Absturzprotokoll bleiben ebenfalls dort.

Das bedeutet auch, dass eine wiederhergestellte Debrid-, Assistent- oder OpenSubtitles-Verbindung ihren Schlüssel erneut braucht.

## Auf ein neues Handy umziehen

1. Exportiere auf dem alten Handy ein Backup.
2. Kopiere die Datei auf das neue Handy.
3. Installiere Maglev dort und gehe die Schritte beim ersten Start durch.
4. Stelle das Backup wieder her und wähle, was du willst.
5. Gib alle API-Schlüssel neu ein und lege deinen Download-Ordner neu fest, wenn es ein anderes Gerät ist.
