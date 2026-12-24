---
title: "Debrid-Dienste mit Maglev"
description: "Verbinde dein eigenes Konto bei TorBox, AllDebrid, Real-Debrid oder Offcloud, um Torrents in Maglev ohne Peers-Teilen in direkte Downloads zu verwandeln."
sidebar:
  order: 16
---

<div class="maglev-tldr">
  <strong>Kurze Antwort:</strong> Verbinde dein Konto unter <strong>Einstellungen → Debrid-Dienste</strong> und wähle dann beim Hinzufügen eines Torrents <strong>Debrid</strong>.
</div>

Ein **Debrid**-Dienst lädt einen Torrent auf seinen eigenen Servern herunter und gibt dir die Dateien dann über einen schnellen Direktlink. Es ist ein kostenpflichtiger Dienst, für den du dich selbst anmeldest. Maglev funktioniert ohne ihn genauso.

## Einen Dienst verbinden

1. Öffne **Einstellungen → Debrid-Dienste**.
2. Schalte **Debrid verwenden** ein.
3. Tippe unter **Dienste** auf einen Dienst: **TorBox**, **AllDebrid**, **Real-Debrid** oder **Offcloud**.
4. Melde dich mit dem Code oder der PIN, die Maglev zeigt, auf der Webseite des Dienstes an, oder füge einen API-Schlüssel ein.

Jeder Debrid-Dienst in Maglev ist als Experimentell markiert. Jeder braucht einen kostenpflichtigen Tarif bei dem Dienst, der App-Zugriff erlaubt, und funktioniert vielleicht nicht für jedes Konto. Kostenlose TorBox-Konten funktionieren auf der Webseite von TorBox; ein kostenpflichtiger TorBox-Tarif erlaubt Maglev, sie zu nutzen.

## Einen Torrent mit Debrid hinzufügen

Wenn **Debrid verwenden** an ist, zeigt Torrent hinzufügen eine Auswahl zwischen **Direkt** und **Debrid · \<Dienst\>**. **Direkt** lädt von Leuten herunter, die den Torrent teilen; **Debrid** bittet den Dienst, ihn zu holen, und speichert die Dateien dann auf deinem Handy.

Unter **Einstellungen → Debrid-Dienste → Torrents hinzufügen**:

- **Standard für neue Torrents** ist die Auswahl, mit der Torrent hinzufügen beginnt. Du kannst sie für jeden Torrent ändern.
- **Wenn der Dienst ihn nicht hat** legt fest, was passiert, wenn der Dienst den Torrent noch nicht zwischengespeichert hat: **Fragen**, **Dort holen** (nutzt einen der aktiven Downloads deines Kontos) oder **Direkt herunterladen**.
- **Nach dem Download vom Dienst entfernen** gibt Speicherplatz in deinem Konto frei, sobald die Dateien auf deinem Handy sind.

## Datenschutz

Der Dienst sieht jeden Torrent, den du ihm schickst, und deine IP-Adresse. Peers sehen den Dienst, nicht dich. Mit Debrid wird ein Magnet nicht über Peers aufgelöst.

## Grenzen

- Ein Debrid-Dienst kann einen Torrent ablehnen, keine Slots mehr frei haben oder ausgefallen sein. Maglev bietet dann an, stattdessen direkt herunterzuladen.
- Das Trennen eines Dienstes stoppt die Übertragungen, die ihn nutzen. Unfertige Dateien bleiben in deinen Downloads und nichts wird gelöscht.
- Debrid behandelt Torrents. Datei- und Videolinks werden wie üblich heruntergeladen.
