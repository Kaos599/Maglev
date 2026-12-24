# Messages d’erreur des services debrid

_Corrigez les erreurs TorBox, AllDebrid, Real-Debrid et Offcloud : clé API, offre expirée ou incomplète, quota, réseau et tâches de torrent échouées._

Messages affichés quand un service debrid arrête ou refuse un torrent. Toute tâche arrêtée peut basculer sur un téléchargement direct. Les messages prennent TorBox comme exemple ; le vôtre affiche son propre nom.

Voir aussi : [Services debrid](/maglev/docs/guides/debrid)

## Messages

### TorBox vous a déconnecté

Reconnectez-vous pour continuer.

Code : DEBRID_SIGN_IN

### TorBox veut confirmer cette connexion

Ouvrez l’e-mail que TorBox vous a envoyé, puis réessayez.

Code : DEBRID_CONFIRM

### TorBox a fermé ce compte

Déconnectez-le, ou téléchargez directement à la place.

Code : DEBRID_ACCOUNT_CLOSED

### Votre offre TorBox ne le permet pas

Téléchargez-le directement à la place.

Code : DEBRID_PLAN

### Votre offre TorBox ne peut pas être utilisée depuis les apps

Téléchargez-le directement, ou passez à une offre TorBox payante.

Code : DEBRID_PLAN_NO_APPS

### Trop volumineux pour votre offre TorBox

Ce torrent dépasse la limite de taille de votre offre TorBox. Téléchargez-le directement à la place.

Code : DEBRID_TOO_LARGE

### Votre compte TorBox est plein

Tous ses téléchargements actifs sont occupés. Réessayez quand l’un d’eux se termine.

Code : DEBRID_LIMIT

### Vous avez épuisé l’allocation de téléchargement TorBox du jour

Réessayez plus tard, ou téléchargez-le directement.

Code : DEBRID_QUOTA

### TorBox ne répond pas

Maglev réessaiera tout seul.

Code : DEBRID_UNAVAILABLE

### TorBox n’a pas pu récupérer ce torrent

Il n’a peut-être personne qui le partage.

Code : DEBRID_FAILED

### TorBox a refusé ce torrent

Téléchargez-le directement à la place.

Code : DEBRID_REFUSED

### TorBox n’autorise pas ce réseau

Désactivez votre VPN ou essayez un autre réseau.

Code : DEBRID_NETWORK_REFUSED

### Ce torrent n’est plus sur TorBox

Il y a été supprimé.

Code : DEBRID_GONE

### Ce torrent a été envoyé avec un autre compte TorBox

Renvoyez-le avec le compte que vous utilisez maintenant.

Code : DEBRID_OTHER_ACCOUNT

### TorBox a rencontré un problème

Quelque chose s’est mal passé. Réessayez, ou téléchargez-le directement.

Code : DEBRID_UNKNOWN
