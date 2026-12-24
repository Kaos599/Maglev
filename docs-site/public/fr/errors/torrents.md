# Messages d’erreur des torrents

_Corrigez les erreurs d’ajout ou de téléchargement d’un torrent ou d’un lien magnet dans Maglev : lien invalide, tracker en échec et pairs bloqués._

Messages que vous pouvez voir en ajoutant un lien magnet ou un fichier `.torrent`, ou pendant qu’un torrent tourne.

Voir aussi : [Torrents et liens magnet](/maglev/docs/guides/torrents) · [Vitesse, file d’attente et partage](/maglev/docs/guides/speed-and-seeding)

## Messages

### Ce lien n’est pas un torrent valide

Le lien magnet ou le fichier `.torrent` est incomplet ou illisible.

**Que faire :** Copiez le lien magnet complet ou téléchargez à nouveau le fichier `.torrent`.

Code : INVALID_SOURCE

### Impossible de lire ce fichier

Le fichier `.torrent` n’a pas pu être ouvert ni analysé.

**Que faire :** Téléchargez à nouveau le fichier `.torrent` et partagez-le ou ouvrez-le avec Maglev.

Code : FILE_UNREADABLE

### Déjà dans votre liste

Ce torrent est déjà dans Transferts.

**Que faire :** Ouvrez-le depuis Transferts au lieu de l’ajouter à nouveau.

Code : DUPLICATE

### Aucun pair n’a répondu avec la liste des fichiers

Maglev a attendu que quelqu’un partageant ce torrent envoie sa liste de fichiers, et personne n’a répondu.

**Que faire :** Laissez-le tourner quelques minutes, vérifiez votre réseau ou votre VPN, ou essayez un torrent avec plus de pairs.

Code : METADATA_TIMEOUT

### Problème de tracker

Un tracker n’a pas répondu ou a renvoyé une erreur.

**Que faire :** Un torrent peut encore trouver des pairs via d’autres trackers ou le DHT. Consultez l’onglet **Trackers** pour les détails.

Code : TRACKER

### Des fichiers sont manquants

Les fichiers téléchargés ont été déplacés, renommés ou supprimés en dehors de Maglev.

**Que faire :** Appuyez sur **Revérifier** si vous les avez remis en place, ou supprimez le torrent.

Code : FILES_MISSING
