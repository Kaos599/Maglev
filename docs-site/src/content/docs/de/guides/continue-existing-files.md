---
title: "Dateien, die schon auf deinem Handy sind"
description: "Was Maglev prüft, wenn Dateien für einen Torrent, Link oder ein Video schon im Download-Ordner liegen, und was jede Auswahl bewirkt."
sidebar:
  order: 17
---

<div class="maglev-tldr">
  <strong>Kurze Antwort:</strong> Wenn Dateien mit denselben Namen schon im Ordner liegen, zeigt Maglev sie zuerst und fragt, bevor es etwas ändert.
</div>

Wenn du einen Torrent, Link oder ein Video hinzufügst und der Ordner schon Dateien mit denselben Namen enthält, schaut Maglev nach, bevor es schreibt. Die ersten Angaben stammen aus Namen und Größen; Inhalte werden nur gelesen, wenn eine Datei geprüft wird.

## Das Blatt „Dateien schon hier“

Bei einem Torrent sagt das Blatt **5 Dateien schon hier** mit einer Zeile wie **4,2 GB von 21,4 GB**. Es bietet drei Auswahlmöglichkeiten:

- **Fortfahren** prüft die vorhandenen Dateien und behält jeden passenden Teil.
- **Neuer Ordner** fügt den Torrent woanders hinzu und lässt die alten Dateien in Ruhe.
- **Nicht jetzt** schließt das Blatt. Der Torrent wartet, markiert mit **Deine Entscheidung nötig**, und **Ordner wählen** öffnet das Blatt erneut. Ein Link oder Video wartet mit **Schon hier · wählen** auf seiner Karte.

Maglev erreicht die Dateien einer anderen App über Androids Ordnerauswahl: Dateien einer früheren Installation gehören einer anderen App, und Android 11 und neuer verlangt, dass du den Ordner erlaubst. **Fortfahren** öffnet diese Auswahl (falls ein Ordner, den du erlaubt hast, ihn schon abdeckt, öffnet sie sich nicht). Maglev liest jede Datei über diese Berechtigung, kopiert sie, prüft die Kopie und tauscht sie ein. Dateien einer früheren Installation bleiben, wie sie sind, daher bittet Maglev um einen anderen Ordner.

## Dateien prüfen

Die Seite zeigt **Dateien werden geprüft** mit einem Balken wie **2,6 GB von 4,2 GB geprüft**. Jede vorhandene Datei bekommt eine Zeile: **Bereit**, **Anders**, **Wird geprüft** oder **Wartet**. Eine Zeile zählt die Dateien, die **Nicht hier** sind. **Abbrechen** verwirft die laufende Kopie, lässt ihr Original unverändert und behält die bereits übernommenen Dateien.

Wenn eine Kopie nicht passt, zeigt Maglev **Diese Dateien können nicht verwendet werden** mit dem Grund, etwa **Nicht genug Speicher · 3,1 GB mehr**, und bietet **Neuer Ordner** oder **Nicht jetzt**.

## Dateien sind anders

Wenn Dateien vorhanden waren, aber zu nichts passen, listet das Blatt sie auf und sagt **2 Dateien sind anders**. Du wählst:

- **Überspringen** behält die Dateien genau so, wie sie sind, und markiert sie mit **Überspringen**. Alles andere wird heruntergeladen.
- **Ersetzen** löscht sie von deinem Handy und lädt sie neu herunter.
- **Neuer Ordner** fügt den Torrent stattdessen in einem anderen Ordner hinzu.

Andersartige Dateien werden nie ohne deine Antwort überschrieben oder gelöscht. Wenn eine andere App eine Datei unter einem Namen neu anlegt, den Maglev gerade übernommen hat, speichert Maglev seine Kopie daneben, und das Blatt sagt **Maglevs Kopie wird gespeichert als ...**.

Ein Link oder Video funktioniert genauso: **Schon heruntergeladen** oder **Gleicher Name schon hier**, mit **Datei behalten** oder **Erneut herunterladen**; **Teil schon hier**, mit **Fortfahren** oder **Neu beginnen**. **Erneut herunterladen** speichert eine Kopie unter einem neuen Namen.

## Dateipriorität: Zuerst, Normal, Überspringen

Wähle auf dem Tab Dateien eines Torrents Dateien aus oder tippe auf eine unfertige Datei und wähle **Zuerst**, **Normal** oder **Überspringen**.

- **Zuerst** wird vor den anderen Dateien geholt: ein früherer Durchgang, keine höhere Geschwindigkeit.
- **Normal** lädt in Torrent-Reihenfolge mit dem Rest.
- **Überspringen** lässt die Datei auf deinem Handy und stoppt ihren Download. **Entfernen** löscht sie.

Änderungen gelten sofort. Eine fertige Datei kann nicht übersprungen werden: Maglev sagt das und verweist auf **Entfernen**. Mindestens eine Datei muss ausgewählt bleiben.

## Dateien entfernen

**Entfernen** in der Auswahlleiste oder **Datei entfernen** im Blatt einer Datei fragt zuerst: **2 Dateien entfernen?** mit **Löscht 1,4 GB von deinem Handy und stoppt ihren Download. Andere Dateien laufen weiter.** Das löscht Daten und kann nicht rückgängig gemacht werden. Der Torrent bleibt mit diesen übersprungenen Dateien in Übertragungen.

Das Entfernen des ganzen Downloads ist getrennt: Ein fertiger Download bietet **Entfernen (Datei behalten)** oder **Entfernen und Datei löschen**, und fragt dann erneut mit **Datei löschen?**; ein Torrent bietet **Aus Liste entfernen** oder **Mit Dateien löschen**.

## Erneut prüfen

Wenn sich die Dateien eines fertigen Torrents auf dem Datenträger geändert haben, hält Maglev ihn an und zeigt **Dateien wurden nach dem Download geändert. Vor dem Teilen erneut prüfen?** mit **Erneut prüfen** und **Teilen beenden**. **Erneut prüfen** prüft jeden Teil erneut: Teile, die nicht mehr passen, werden neu heruntergeladen, und die Sperre endet. Es ist auch der Ausweg, wenn Dateien außerhalb von Maglev gelöscht wurden: Fehlende Dateien werden neu heruntergeladen. Du findest es außerdem unter **Weitere Optionen** → **Probleme beheben…** → **Dateien erneut prüfen**. Es ist deaktiviert, während eine Prüfung läuft, während Dateien verschoben werden und wenn die SD-Karte entfernt ist.
