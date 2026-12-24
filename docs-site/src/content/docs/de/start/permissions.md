---
title: "Berechtigungen und erster Start"
description: "Was Maglev beim ersten Start unter Android abfragt, was passiert, wenn du erlaubst oder überspringst, und wo du es später änderst."
sidebar:
  order: 2
---

Beim ersten Öffnen von Maglev richten ein paar kurze Bildschirme Benachrichtigungen, den Download-Ordner, das Laufen im Hintergrund und mobile Daten ein. Du kannst jeweils zustimmen oder weitergehen, und jede Wahl lässt sich später ändern.

## Die Schritte, in der richtigen Reihenfolge

1. **Willkommen.** **Loslegen** geht zum nächsten Schritt. **Einrichtung überspringen** beendet die Einrichtung sofort und behält die Standardeinstellungen.

2. **Benachrichtigungen** (nur ab Android 13). Maglev fragt, ob es dich benachrichtigen darf, wenn ein Download fertig ist, und ob es den Fortschritt anzeigen darf. **Erlauben** öffnet die Benachrichtigungsabfrage von Android. **Nicht jetzt** geht ohne sie weiter. Unter Android 12 und älter wird dieser Schritt nicht angezeigt, weil es in diesen Versionen keine Benachrichtigungsberechtigung zu erfragen gibt.

3. **Download-Ordner.** Der Bildschirm zeigt, wohin fertige Dateien gehen, standardmäßig `Download/Maglev`. **Diesen Ordner verwenden** behält ihn. **Anderen wählen…** öffnet die Ordnerauswahl von Android. **Überspringen** behält den aktuellen Ordner. Unter Android 10 und älter fragt **Diesen Ordner verwenden** auch nach Speicherzugriff, weil das Speichern in einem öffentlichen Ordner ihn braucht. Wenn du ablehnst, zeigt der Schritt eine Warnung und bleibt offen. Kann Maglev nicht direkt in den gewählten Ordner schreiben, kopiert es jede Datei hinein, sobald sie fertig ist, und der Bildschirm sagt das auch.

4. **Weiterlaufen lassen.** Android kann Downloads stoppen, um Akku zu sparen. **Erlauben** öffnet die Akku-Einstellungen von Android mit der Bitte, Maglev auszunehmen, damit Downloads im Hintergrund weiterlaufen. **Überspringen** lässt die Einstellung, wie sie ist.

5. **Mobile Daten.** Wähle **Nur Wi-Fi** oder **Wi-Fi und mobile Daten** und tippe dann auf **Weiter**. Zuerst ist **Wi-Fi und mobile Daten** ausgewählt. Mit **Nur Wi-Fi** warten Downloads, bis du über Wi-Fi verbunden bist. **Weiter** speichert die Wahl und schließt die Einrichtung ab.

## So sehen die Bildschirme aus

<div class="maglev-shots">
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-01-welcome.webp" alt="Erster Start: Fast jeden Link herunterladen, mit Loslegen und Einrichtung überspringen." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-02-notifications.webp" alt="Der Schritt Benachrichtigungen: Erfahre, wenn es fertig ist, mit Erlauben und Nicht jetzt." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-03-folder.webp" alt="Der Schritt Download-Ordner: Download/Maglev, mit Diesen Ordner verwenden, Anderen wählen… und Überspringen." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-04-background.webp" alt="Der Schritt Weiterlaufen lassen: Läuft weiter, mit Erlauben und Überspringen." width="540" height="1200" loading="lazy" />
  </figure>
  <figure class="maglev-shot">
    <img src="/maglev/docs/screens/permissions-05-mobile-data.webp" alt="Der Schritt Mobile Daten: Nur Wi-Fi oder Wi-Fi und mobile Daten, mit Weiter." width="540" height="1200" loading="lazy" />
  </figure>
</div>

## Wenn du auf Nicht jetzt oder Überspringen tippst

- Benachrichtigungen: Maglev kann weder Download-Fortschritt noch Fertig-Meldungen anzeigen, und Android zeigt die Benachrichtigung des Download-Dienstes nicht. Downloads laufen weiter, solange die App offen ist, aber Android stoppt sie im Hintergrund eher.
- Download-Ordner: Maglev behält den Ordner, der auf dem Bildschirm bereits angezeigt wird.
- Weiterlaufen lassen: Es ändert sich nichts, und Android kann Downloads stoppen, während das Handy ungenutzt ist.
- **Einrichtung überspringen** bei Willkommen: Es gelten alle Standardwerte, auch Downloads über mobile Daten.

## Eine Wahl später ändern

- Benachrichtigungen: Android-Einstellungen → Apps → Maglev → Benachrichtigungen.
- Akku: Android-Einstellungen → Apps → Maglev → Akku und dann uneingeschränkte Hintergrundnutzung erlauben. Die genaue Bezeichnung hängt von deiner Android-Version ab.
- Download-Ordner: In Maglev unter Einstellungen → Speicher.
- Mobile Daten: In Maglev unter Einstellungen → Netzwerk → Nur Wi-Fi.
- Speicherzugriff unter Android 10 und älter: Android-Einstellungen → Apps → Maglev → Berechtigungen → Speicher.
