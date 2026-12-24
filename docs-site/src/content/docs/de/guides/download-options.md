---
title: "Downloadoptionen für Videos"
description: "Jede Auswahl unter Downloadoptionen für einen Videolink: was gespeichert wird, Qualität, Tonformat, Untertitel, Dateiname und Ordner."
sidebar:
  order: 4
---

<div class="maglev-tldr">
  <strong>Kurze Antwort:</strong> <strong>Downloadoptionen</strong> enthält jede Auswahl für ein Video: was gespeichert wird, Qualität, Tonformat, Untertitel, Name und Ordner.
</div>

**Downloadoptionen** enthält jede Auswahl für einen Videolink und wird über **Mehr Optionen** der Schnellkarte oder den Link selbst geöffnet. Maglev liest die Seite und zeigt nur, was sie anbietet. Die Schnellkarte wird unter [Videos und Audio](/maglev/docs/guides/video-and-audio) erklärt.

## Was du speicherst

Der Schalter über der Liste wählt, was gespeichert wird: **Video** behält Bild und Ton, **Audio** nur den Ton, **Foto** speichert die Fotos eines Beitrags, und **Alle** speichert jedes Foto und Video eines Beitrags. Nur die Arten, die die Seite hat, erscheinen. Ein Musiklink öffnet unter **Audio**, ein Beitrag mit Fotos unter **Foto** und ein Beitrag mit Fotos und Videos unter **Alle**.

## Videoqualität

Unter **Video** ist jede Zeile eine Bildqualität, die die Seite anbietet, etwa **1080p · 252 MB**. Eine normale Größe ist die Angabe der Seite; **~** markiert eine Schätzung aus Bitrate und Länge. HDR-Versionen haben eigene Zeilen (**1080p HDR**). Maglev wählt für dich eine Standardzeile aus deiner Einstellung für Videoqualität.

## Ton und Format

Unter **Audio** listet **Tonqualität** die reinen Tondateien, die die Seite anbietet, gruppiert nach Bitrate: **160 kbps · Beste · 4,1 MB**, **Verlustfrei (FLAC) · 31 MB** oder **Audio · 3 MB**, wenn die Bitrate unbekannt ist. Bei mehr als einer Zeile ist die oberste mit **Beste** und die unterste mit **Kleinste** markiert.

**Format** wählt, was gespeichert wird: **Beste Qualität**, **Original**, **Opus**, **M4A** oder **MP3**. **Beste Qualität** speichert den besten Ton so, wie er ist: Opus bleibt Opus, AAC wird M4A, MP3, FLAC und WAV werden behalten. **Original** behält die Datei der Seite selbst. **Opus** und **M4A** erscheinen nur, wenn die Seite diesen Ton hat; wenn deine Einstellung nicht angeboten wird, wählt Maglev das nächstliegende abspielbare Format und sagt es.

**MP3-Bitrate** erscheint nur mit **MP3**: **Variabel**, **320 kbps**, **256 kbps**, **192 kbps**, **128 kbps** oder **96 kbps**. **Variabel** passt sich dem Ton an; eine feste Rate über der Quelle wird als größer, nicht besser vermerkt. Bei Opus warnt eine Zeile, dass manche Autoradios und ältere Player es nicht abspielen können.

Ohne reine Tondatei zeigt **Audio** eine Zeile **Nur Audio**, und der Ton wird aus dem Video herausgenommen; **Format** bietet dann **M4A** und **MP3** an.

## Tonsprache

Unter **Video** enthält der Abschnitt **Ton**, was der Ton anbietet. **Tonsprache** erscheint bei mehr als einer Tonspur: Tippe darauf, um im Blatt eine zu wählen. **Tonqualität** erscheint, wenn der Ton mehr als eine Version hat und die Datei sie behält, mit Chips wie **Normal** und **Klein**: **Normal** behält mehr vom Ton, **Klein** spart Speicher. **Audio** hat stattdessen eigene Zeilen für **Tonqualität**.

## Untertitel

**Untertitel** erscheint unter **Video**, wenn die Seite welche anbietet. **Untertitel speichern** ist aus, bis du es einschaltest; jede Sprache, die du wählst, wird als eigene Datei neben dem Video gespeichert, und mit **Untertitel, Cover und Kapitel ins Video einbetten** unter [Einstellungen → Videoseiten](/maglev/docs/settings#video-sites) trägt ein zusammengefügtes Video sie auch in der Datei. **Sprachen** öffnet das Blatt **Untertitelsprachen**: die eigenen Spuren der Seite und dann **Automatisch erstellt**, die Fehler enthalten können. Hake so viele an, wie du willst, und tippe auf **Fertig**; Herunterladen wartet, bis mindestens eine gewählt ist.

## Dateiname und Ordner

**Dateiname** ist der Name der gespeicherten Datei, mit ihrer Endung am Ende des Feldes. Maglev schlägt einen aus dem Titel des Videos und der gewählten Zeile vor; dein eigener Name bleibt bei Qualitätsänderungen erhalten. Halte ihn frei von Schrägstrichen und fülle ihn aus, wenn er leer ist. Unter **Foto** und **Alle** bekommt jedes Element seinen Platz im Beitrag als Nummer. **Speichern unter** zeigt, wohin die Datei geht: der Standardordner, ein Typordner wie Videos oder Musik oder einer, den du wählst und für das nächste Mal in deinen gespeicherten Ordnern behalten wirst.

## Playlist-Ordner und Nummerierung

Ein Playlist-Link öffnet **Videos auswählen**, nicht diesen Bildschirm. Dort entscheidet [Einstellungen → Videoseiten](/maglev/docs/settings#video-sites) zwei Dinge: **Playlists bekommen einen eigenen Ordner** speichert eine Playlist oder ein Album in einem nach ihm benannten Ordner, und **Dateien in Playlist-Reihenfolge nummerieren** beginnt jede Datei mit ihrem Platz, etwa `01 - Title`. Beide sind standardmäßig an.

## Herunterladen und Zur Warteschlange hinzufügen

**Herunterladen** startet die Datei mit den obigen Auswahlen. **Zur Warteschlange hinzufügen** fügt sie pausiert hinzu: Sie wartet unter **Nicht gestartet** in Übertragungen, bis du auf **Alle starten** oder ihr eigenes **Starten** tippst. **Foto** und **Alle** zeigen nur **Herunterladen**: Ein Stapel wird nacheinander über die Playlist-Warteschlange gespeichert. Über den Buttons wiederholt **Du bekommst** Qualität, Ton, Untertitel und Größe.

## Woher die Standardwerte kommen

Der Bildschirm beginnt mit den Einstellungen → Videoseiten: **Speichern als**, **Videoqualität**, **Tonsprache**, **Audioqualität**, **Audioformat**, **MP3-Bitrate** und dem Einbetten-Schalter. Untertitelsprachen beginnen mit den Einstellungen → Untertitel. Alles, was du hier änderst, gilt nur für diesen Download; die Einstellungen behalten ihre Werte für den nächsten Link.
