# Messages d’erreur des sites vidéo

_Corrigez les erreurs quand Maglev lit ou télécharge depuis un site vidéo : lien non pris en charge, connexion demandée, débit limité et vidéo bloquée._

Retrouvez le message affiché par Maglev pendant la lecture ou le téléchargement d’un lien vidéo.

Voir aussi : [Vidéos et audio](/maglev/docs/guides/video-and-audio) · [Se connecter pour les vidéos réservées aux comptes](/maglev/docs/guides/sign-in)

## Messages

### Aucune vidéo lisible par Maglev ici. Ouvrez-la dans le navigateur de Maglev pour trouver la vidéo.

Le lecteur vidéo de Maglev n’a reconnu aucune vidéo prise en charge sur ce lien.

**Que faire :** Ouvrez le lien dans l’onglet **Navigateur** de Maglev, lancez la vidéo et consultez **Trouver des vidéos**.

Code : SITE_NOT_SUPPORTED

### Ce site ne montre cette vidéo qu’aux personnes connectées.

Le site cache cette vidéo derrière une vérification de compte.

**Que faire :** Connectez-vous dans **Réglages → Sites vidéo → Sites qui utilisent votre compte**, puis réessayez. Les onglets privés n’envoient pas les cookies du compte.

Code : SITE_NEEDS_LOGIN

### Impossible de lire cette vidéo. Réessayez.

Maglev n’a pas pu terminer la lecture des détails de la vidéo sur ce site.

**Que faire :** Appuyez sur **Réessayer**. Si cela échoue encore, lancez **Réglages → Sites vidéo → Mettre à jour maintenant**.

Code : SITE_FAILED

### Il n’y a pas de vidéo dans cette publication. Ouvrez-la dans le navigateur de Maglev pour la voir.

Ce lien pointe vers une publication sans vidéo téléchargeable (par exemple du texte ou des images seulement).

**Que faire :** Ouvrez la page dans l’onglet **Navigateur** de Maglev pour voir ce qu’elle contient.

Code : SITE_NO_VIDEO

### Le site la propose dans un format que Maglev ne peut pas encore enregistrer. Ouvrez-la dans le navigateur de Maglev pour chercher une autre copie.

Le site ne proposait que des formats vidéo que Maglev ne peut pas enregistrer pour le moment.

**Que faire :** Mettez à jour la prise en charge vidéo dans **Réglages → Sites vidéo**, ou ouvrez la page dans l’onglet **Navigateur** de Maglev.

Code : SITE_NO_FORMAT

### Les sites vidéo ne sont pas disponibles dans cette version.

La prise en charge des sites vidéo est absente ou désactivée dans cette version de Maglev.

**Que faire :** Installez un APK officiel depuis [Installer Maglev](/maglev/docs/start/install).

Code : VIDEO_SITES_UNAVAILABLE

### La prise en charge vidéo utilise encore la version fournie avec l’app, et les sites la refusent. Maglev récupère la nouvelle tout seul en Wi-Fi, ou appuyez sur Mettre à jour maintenant.

Le lecteur vidéo intégré est plus ancien que ce que le site exige actuellement.

**Que faire :** Connectez-vous au Wi-Fi et laissez Maglev se mettre à jour automatiquement, ou appuyez sur **Mettre à jour maintenant** dans **Réglages → Sites vidéo**.

Code : VIDEO_SITES_OUTDATED

### Ce site envoie la vidéo en petits morceaux. Ouvrez-la dans le navigateur de Maglev, lancez-la, puis appuyez sur la vidéo dans Trouver des vidéos.

Ce site livre la vidéo en petits morceaux de flux au lieu d’un seul fichier direct.

**Que faire :** Ouvrez la page dans l’onglet **Navigateur** de Maglev, lancez la lecture, puis appuyez sur la vidéo dans **Trouver des vidéos**.

Code : SITE_STREAM_ONLY

### Le site verrouille cette vidéo, donc Maglev ne peut pas l’enregistrer.

La vidéo est protégée par DRM et ne peut pas être enregistrée.

**Que faire :** Maglev ne contourne pas la protection DRM.

Code : SITE_PROTECTED

### Elle est peut-être privée, supprimée ou bloquée dans votre région.

La vidéo est peut-être privée, supprimée ou bloquée dans votre région.

**Que faire :** Ouvrez le lien dans un navigateur pour vérifier qu’il est toujours public et disponible.

Code : SITE_UNAVAILABLE

### Réessayez une fois qu’elle sera sortie.

Cette vidéo ou première n’a pas encore commencé.

**Que faire :** Attendez sa publication, puis réessayez.

Code : SITE_UPCOMING

### Maglev pourra l’enregistrer une fois le direct terminé.

C’est un direct en cours.

**Que faire :** Attendez la fin du direct et réessayez.

Code : STREAM_LIVE

### Elle est vide, ou toutes ses vidéos sont privées ou supprimées.

La playlist n’a aucune vidéo publique que Maglev peut lire.

**Que faire :** Vérifiez dans un navigateur que la playlist est publique et contient des vidéos.

Code : PLAYLIST_EMPTY

### Le site n’a pas répondu à temps. Réessayez.

Le site a mis trop de temps à répondre.

**Que faire :** Vérifiez votre connexion internet et appuyez sur **Réessayer**.

Code : READ_TIMEOUT

### Maglev ne lit pas de vidéo depuis les adresses de votre propre réseau.

Maglev ne récupère pas de pages vidéo depuis les adresses de votre réseau domestique.

**Que faire :** Utilisez un lien internet public, ou ouvrez directement les adresses locales si besoin.

Code : LAN_ADDRESS

### Snapchat ne fonctionne pas pour le moment. Maglev met à jour son lecteur vidéo tout seul, donc réessayez plus tard.

Snapchat a modifié son site et le lecteur ne peut pas le lire pour le moment.

**Que faire :** Attendez la mise à jour automatique de la prise en charge vidéo de Maglev, puis réessayez plus tard.

Code : SITE_SNAPCHAT_DOWN

### Les stories et profils Snapchat ne peuvent pas être enregistrés.

Les stories et profils Snapchat ne sont pas pris en charge.

**Que faire :** Essayez plutôt un lien direct vers une vidéo Spotlight.

Code : SITE_SNAPCHAT_STORY

### Votre compte ne peut pas regarder cette vidéo. Elle est peut-être réservée aux membres ou privée.

Le compte avec lequel vous êtes connecté n’a pas l’autorisation de voir cette vidéo.

**Que faire :** Vérifiez dans un navigateur que votre compte peut la regarder.

Code : SITE_SIGN_IN_REFUSED

### YouTube a bloqué cette vidéo même avec votre compte. Se reconnecter n’y changera rien. Réessayez plus tard.

Le site a bloqué la requête même avec votre compte connecté.

**Que faire :** Essayez un autre réseau ou désactivez votre VPN, puis réessayez.

Code : SITE_BLOCKED_WITH_SIGN_IN

### YouTube limite votre compte ou votre connexion pendant jusqu’à une heure. Réessayez plus tard.

Le site a temporairement ralenti les requêtes de votre compte ou de votre réseau.

**Que faire :** Attendez un moment avant de réessayer, ou désactivez votre VPN.

Code : SITE_RATE_LIMITED

### Désactivez la navigation privée pour utiliser votre compte. Sur ce téléphone, la désactiver vous déconnecte aussi de tous les sites du navigateur de Maglev.

Les onglets de navigation privée n’envoient ni n’enregistrent jamais les cookies du compte.

**Que faire :** Utilisez un onglet normal ou **Réglages → Sites vidéo → Sites qui utilisent votre compte**.

Code : SIGN_IN_PRIVATE

### Le navigateur de Maglev ne peut pas partager sa connexion sur ce téléphone.

Maglev n’a pas pu terminer la connexion à ce site dans son navigateur intégré.

**Que faire :** Importez un fichier de cookies dans **Réglages → Sites vidéo → Sites qui utilisent votre compte** seulement si vous faites confiance à la source.

Code : SIGN_IN_BROWSER_UNSUPPORTED

### Ce site ne montre cette vidéo qu’aux personnes connectées.

Aucune session de connexion enregistrée n’a été trouvée pour ce site.

**Que faire :** Connectez-vous dans **Réglages → Sites vidéo → Sites qui utilisent votre compte**.

Code : SIGN_IN_MISSING

### Maglev ne peut plus ouvrir le fichier de cookies que vous avez importé.

Le fichier de cookies choisi n’a pas pu être lu.

**Que faire :** Choisissez un fichier de cookies `.txt` valide et réessayez.

Code : SIGN_IN_FILE_UNREADABLE

### Maglev n’a pas pu utiliser votre compte à l’instant. Réessayez.

La connexion au compte n’est pas disponible pour le moment.

**Que faire :** Redémarrez Maglev ou vérifiez si une mise à jour de l’app est disponible.

Code : SIGN_IN_UNAVAILABLE

### Connectez-vous à internet, puis réessayez.

Maglev n’a pas pu joindre le site avec votre connexion actuelle.

**Que faire :** Vérifiez votre Wi-Fi, vos données mobiles ou votre VPN, puis appuyez sur **Réessayer**.

Code : NETWORK

### YouTube a besoin d’une partie de Maglev qui ne fonctionne pas sur ce téléphone. Réinstaller Maglev peut régler le problème.

L’assistant nécessaire pour lire la page de ce site s’est arrêté de façon inattendue.

**Que faire :** Réessayez, et mettez à jour la prise en charge vidéo dans **Réglages → Sites vidéo**.

Code : SITE_JS_ENGINE_FAILED

### Ce site ne laisse pas Maglev lire cette page pour le moment. Ouvrez-la plutôt dans le navigateur de Maglev.

Code : SITE_BLOCKS_READER
