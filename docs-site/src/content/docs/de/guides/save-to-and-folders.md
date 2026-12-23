---
title: "Speichern unter und gespeicherte Ordner"
description: "Wähle den Speicherordner für einen Download in Maglev, hefte gespeicherte Ordner an und ändere den standardmäßigen Download-Ort unter Android."
sidebar:
  order: 8
---

<div class="maglev-tldr">
  <strong>Kurze Antwort:</strong> <strong>Speichern unter</strong> auf jedem Hinzufügen-Bildschirm legt fest, wohin dieser Download geht. Gespeicherte Ordner behalten die, die du am meisten nutzt.
</div>

Jeder Hinzufügen-Bildschirm und die Download-Karte des Browsers zeigen eine Karte **Speichern unter**. Diese Seite behandelt die Auswahl darauf, die Ordner, die Maglev sich merkt, und wie sie mit **Nach Typ sortieren** zusammenspielen.

## Die Karte Speichern unter

Die Zeile unter dem Titel ist das genaue Ziel für diesen Download, zum Beispiel `Download/Maglev/Videos`.

Darunter liegen Chips: **Standard**, der Typordner, den Maglev aus der Datei gelesen hat (etwa **Videos**), deine drei zuletzt gespeicherten Ordner und **Mehr**. **Standard** legt die Datei direkt in deinem Download-Ordner ab, ein Typ-Chip in den Typordner und ein Chip eines gespeicherten Ordners in diesen Ordner.

Tippe auf **Mehr**, um alle Auswahlmöglichkeiten in einem Blatt zu sehen: **Standardordner**, alle **Typordner** und deine eigenen Ordner unter **Deine Ordner**. Am unteren Rand des Blattes gibt es zwei Wege, einen hinzuzufügen:

- **Neuer Ordner** legt einen Ordner in deinem Download-Ordner an. Gib einen Namen ein und tippe auf **Ordner verwenden**. Existiert schon ein Ordner mit diesem Namen, nutzt Maglev ihn.
- **Vom Handy wählen** öffnet die Ordnerauswahl von Android.

Eine Auswahl gilt nur für diesen Download. Die Karte zeigt dann **Nur für diesen Download**, und dein Standardordner bleibt, wie er ist.

## Gespeicherte Ordner

Wenn du einen Ordner wählst oder benennst und Maglev ihn beschreiben kann, kommt der Ordner zu deiner gespeicherten Liste. Maglev behält die 20 neuesten, die neuesten zuerst, eine neue Auswahl verdrängt also die älteste. Der Download-Ordner und die Typordner kommen nie in die Liste, weil sie schon einen eigenen Chip haben. Ein Ordner, den du benutzt hast, rückt nach einem hinzugefügten Download nach vorn.

Um die Liste zu prüfen oder aufzuräumen, öffne **Einstellungen → Speicher → Gespeicherte Ordner**. Jede Zeile zeigt den Kurznamen und den Pfad des Ordners. Tippe auf das Papierkorb-Symbol, um einen zu entfernen. Ein Hinweis mit **Rückgängig** erscheint für ein paar Sekunden, und **Rückgängig** setzt den Ordner an seine alte Stelle zurück, außer du hast ihn inzwischen wieder hinzugefügt. **Alle löschen** leert die Liste nach einer Bestätigung.

Einen Ordner zu entfernen nimmt ihn nur aus der Liste. Deine Dateien bleiben, wo sie sind.

## Nach Typ sortieren und ein selbst gewählter Ordner

Ist **Nach Typ sortieren** an und nichts ausgewählt, sortiert Maglev den Download in seinen Typordner. Wenn du einen eigenen Ordner wählst, nutzt Maglev ihn so, wie er ist: Die Datei geht direkt hinein.

Wenn du deinen Download-Ordner wählst, zeigt die Karte **Standard**. Wenn du einen der Typordner wählst, zeigt die Karte diesen Typ, statt einen doppelten Eintrag zu speichern.

## Typordner

Die Typordner sind **Videos**, **Musik**, **Dokumente**, **Archive**, **Apps**, **Bilder** und **Andere**. Bei einer neuen Installation ist das Sortieren an; eine Installation mit Einstellungen aus einer älteren Version behält es aus, bis du es einschaltest. Du kannst jeden Typordner unter **Einstellungen → Speicher → Typordner** umbenennen. Jeder Name muss eindeutig sein, unabhängig von Groß- und Kleinschreibung.

## Ordner aus der Auswahl von Android

Wenn du einen Ordner über die Auswahl von Android wählst, erteilt Android den Zugriff über das Storage Access Framework (SAF). Maglev schreibt direkt in Ordner, die es mit einem einfachen Pfad erreichen kann. Bei den anderen lädt es zuerst in seinen eigenen Speicher und kopiert die Datei in deinen Ordner, wenn der Download fertig ist. Die Beschriftung unter **Download-Ordner** unter **Einstellungen → Speicher** sagt dir, welcher Fall gilt: **Dateien werden direkt in diesen Ordner gespeichert** oder **Dateien werden dorthin kopiert, wenn sie fertig sind**.

Wenn ein gespeicherter Ordner verschoben oder gelöscht wurde oder sein Zugriff entzogen wurde, sagt die Karte **Maglev kann nicht speichern unter** gefolgt vom Namen des Ordners und bietet **Erneut wählen** an. Starten und Zur Warteschlange hinzufügen warten, bis du einen funktionierenden Ordner gewählt hast.

## Den Standardordner ändern

Öffne **Einstellungen → Speicher**, tippe dann auf **Ordner ändern** und wähle einen in der Auswahl von Android. Tippe auf **Standardordner verwenden**, um zu `Download/Maglev` zurückzukehren.
