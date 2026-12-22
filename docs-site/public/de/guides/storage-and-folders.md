# Wohin Dateien gespeichert werden

_Finde Dateien in Download/Maglev, wähle unter Android einen eigenen Ordner oder eine SD-Karte und vermeide das 4-GB-Limit von FAT32._

**Kurze Antwort:** Standardmäßig speichert Maglev alles in Download/Maglev auf deinem Handy, damit Dateimanager und Galerie-Apps es sofort sehen.

## Wohin ist mein Download gegangen?

Fertige Downloads liegen in `Download/Maglev`, außer du hast den Ordner geändert oder für diesen Download einen gewählt. Mit **Nach Typ sortieren** an liegen sie eine Ebene tiefer, in **Videos**, **Musik**, **Dokumente**, **Archive**, **Apps**, **Bilder** oder **Andere**. Öffne den Eintrag in **Übertragungen** und tippe auf **Ordner öffnen**, um ihn zu sehen.

Wenn er nicht dort ist:

- **Noch am Herunterladen:** Er ist in **Übertragungen**, noch nicht im Ordner. Ein fertiger Torrent kann **Dateien werden verschoben** zeigen, während er an seinen Platz wandert.
- **Du hast einen Ordner gewählt:** Ein für einen Download gewählter Ordner wird so verwendet, wie er ist, ohne Typordner.
- **Der Ordnerzugriff ist verloren gegangen:** Maglev speichert im App-Speicher, und die Speicher-Seite sagt das. Wähle den Ordner erneut.
- **Die Datei wurde außerhalb von Maglev gelöscht:** Der Eintrag sagt **Datei außerhalb von Maglev gelöscht** und bietet **Erneut herunterladen**.

**Einstellungen → Speicher** zeigt den aktuellen Download-Ordner und die Namen der Typordner.

  ![Einstellungen für Speicher: Download/Maglev, Ordner ändern, Nach Typ sortieren an und die Typordner Videos, Musik, Dokumente, Archive, Apps, Bilder und Andere.](/maglev/docs/screens/storage-and-folders-01.webp)

## Standardordner

Downloads gehen in den internen Speicher nach `Download/Maglev`. Bei einer neuen Installation ist auch **Nach Typ sortieren** an, fertige Dateien landen also zusätzlich in einem Ordner für ihre Art: **Videos**, **Musik**, **Dokumente**, **Archive**, **Apps**, **Bilder** oder **Andere**. Schalte es unter **Einstellungen → Speicher** aus oder benenne seine Ordner um.

## Einen anderen Ordner wählen

1. Öffne **Einstellungen → Speicher**.
2. Tippe auf **Ordner ändern**.
3. Wähle mit der Ordnerauswahl von Android einen Ordner und erteile den Zugriff.

Ein Ordner, den du für einen Download wählst, wird so verwendet, wie er ist, ohne Typordner.

## Speicherplatz freigeben

Maglev prüft den freien Speicherplatz und pausiert Downloads, bevor dein Handy voll ist. Dann bietet der Speicherhinweis **Speicherplatz freigeben** an. Derselbe Bildschirm öffnet sich auf der Seite eines Torrents. Er zeigt, was jetzt frei ist, wie viel Maglev für dein Handy frei hält, und deine fertigen Downloads, den größten zuerst, damit du die entfernen kannst, die du nicht mehr brauchst. Einen Download zu entfernen löscht seine Dateien, und der Bildschirm bestätigt vorher die Gesamtgröße.

## Warum kann ich nicht auf meine SD-Karte speichern?

Eine als **FAT32** formatierte SD-Karte kann keine einzelne Datei über **4 GB** speichern. Maglev lehnt einen größeren Download beim Start nicht ab, du merkst es also erst spät. Bei den meisten Karten wird jede Datei als Kopie angelegt, wenn ihr Download fertig ist: Diese Kopie scheitert, Maglev behält die fertige Datei auf deinem Handy und zeigt **Konnte nicht in deinen Ordner speichern**, und es versucht die Kopie erneut, wenn du den Ordner erneut wählst oder Maglev neu startet. Wenn Maglev direkt auf die Karte schreibt, stoppt der Download stattdessen bei 4 GB mit **Datei ist zu groß für diesen Speicher**. Speichere große Dateien im internen Speicher (`Download/Maglev`) oder nutze eine exFAT-formatierte Karte. Prüfe außerdem, ob Android Maglev noch Zugriff auf den gewählten Ordner auf der Karte gibt.

- **Die Datei ist über 4 GB:** Das Limit gilt pro Datei, nicht pro Karte. Nutze den internen Speicher oder eine exFAT-formatierte Karte.
- **Die Karte wurde entfernt oder der Zugriff entzogen:** Maglev pausiert den Download und bietet **Ordner neu wählen** an.
- **Der Ordner ist schreibgeschützt oder lässt sich nicht direkt beschreiben:** Wähle unter **Einstellungen → Speicher → Ordner ändern** einen anderen Ordner.
- **Die Karte ist voll:** Gib über den Speicherhinweis Speicher frei oder entferne fertige Downloads.

Maglev schreibt nur in Ordner, die Android ihm erlaubt. Wähle den Ordner der Karte mit der Auswahl von Android und erteile den Zugriff; danach schreibt Maglev direkt dorthin, wenn es geht, und kopiert sonst jede Datei, wenn ihr Download fertig ist.

## Wenn es nicht weitergeht

Sieh unter [Speicher-Fehlermeldungen](/maglev/docs/errors/storage) nach Codes wie `DISK_FULL`, `PERMISSION`, `STORAGE_UNAVAILABLE` und `FILE_TOO_LARGE`.
