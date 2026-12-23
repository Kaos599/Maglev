# Debrid-Fehlermeldungen

_Hilfe bei Meldungen, wenn Torrents über TorBox, AllDebrid, Real-Debrid oder Offcloud laufen: API-Schlüssel, abgelaufene Tarife und fehlgeschlagene Aufträge._

Meldungen, die erscheinen, wenn ein Debrid-Dienst einen Torrent stoppt oder ablehnt. Jeder gestoppte Auftrag kann auf den direkten Download zurückfallen. Die Meldungen verwenden TorBox als Beispiel-Dienst; bei dir steht der Name deines Dienstes.

Siehe auch: [Debrid-Dienste](/maglev/docs/guides/debrid)

## Meldungen

### TorBox hat dich abgemeldet

Melde dich erneut an, um weiterzumachen.

Code: DEBRID_SIGN_IN

### TorBox möchte diese Anmeldung bestätigen

Öffne die E-Mail von TorBox und versuche es dann erneut.

Code: DEBRID_CONFIRM

### TorBox hat dieses Konto geschlossen

Trenne die Verbindung, oder lade den Torrent stattdessen direkt herunter.

Code: DEBRID_ACCOUNT_CLOSED

### Dein TorBox-Tarif erlaubt das nicht

Lade ihn stattdessen direkt herunter.

Code: DEBRID_PLAN

### Dein TorBox-Tarif lässt sich nicht in Apps nutzen

Lade ihn direkt herunter, oder wechsle zu einem kostenpflichtigen TorBox-Tarif.

Code: DEBRID_PLAN_NO_APPS

### Zu groß für deinen TorBox-Tarif

Dieser Torrent überschreitet die Größenbeschränkung deines TorBox-Tarifs. Lade ihn stattdessen direkt herunter.

Code: DEBRID_TOO_LARGE

### Dein TorBox-Konto ist voll

Alle aktiven Downloads sind belegt. Versuche es erneut, wenn einer fertig ist.

Code: DEBRID_LIMIT

### Du hast das heutige TorBox-Download-Kontingent aufgebraucht

Versuche es später erneut, oder lade ihn direkt herunter.

Code: DEBRID_QUOTA

### TorBox antwortet nicht

Maglev versucht es von selbst erneut.

Code: DEBRID_UNAVAILABLE

### TorBox konnte diesen Torrent nicht abrufen

Vielleicht teilt ihn niemand.

Code: DEBRID_FAILED

### TorBox hat diesen Torrent abgelehnt

Lade ihn stattdessen direkt herunter.

Code: DEBRID_REFUSED

### TorBox erlaubt dieses Netzwerk nicht

Schalte dein VPN aus, oder versuche es in einem anderen Netzwerk.

Code: DEBRID_NETWORK_REFUSED

### Dieser Torrent ist nicht mehr auf TorBox

Er wurde dort entfernt.

Code: DEBRID_GONE

### Das wurde mit einem anderen TorBox-Konto gesendet

Sende es erneut mit dem Konto, das du jetzt nutzt.

Code: DEBRID_OTHER_ACCOUNT

### TorBox hatte ein Problem

Etwas ist schiefgelaufen. Versuche es erneut, oder lade ihn direkt herunter.

Code: DEBRID_UNKNOWN
