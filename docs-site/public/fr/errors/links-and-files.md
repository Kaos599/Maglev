# Messages d’erreur des liens et des fichiers

_Corrigez les erreurs des liens directs, partages cloud et flux HLS ou DASH : lien expiré, connexion requise, fichier modifié, serveur bloquant et muxage raté._

Messages que vous pouvez voir en téléchargeant un lien direct vers un fichier, un lien de partage cloud ou un flux.

Voir aussi : [Fichiers, liens et lots](/maglev/docs/guides/files-and-links)

## Messages

### Le serveur a renvoyé une erreur

Le site a répondu par un code d’erreur au lieu du fichier.

**Que faire :** Réessayez plus tard ou ouvrez le lien dans le navigateur de Maglev pour vérifier s’il a changé d’adresse.

Code : HTTP_STATUS

### Ce lien demande une connexion

Le serveur exige un compte ou une connexion avant de laisser Maglev télécharger ce fichier.

**Que faire :** Ouvrez la page dans votre navigateur, connectez-vous et copiez un nouveau lien de téléchargement si le site en propose un.

Code : AUTH_REQUIRED

### Le site a refusé ce lien

Le serveur a bloqué la demande de téléchargement.

**Que faire :** Ouvrez la page dans le navigateur de Maglev et lancez le téléchargement depuis là.

Code : LINK_REFUSED

### Ce lien de téléchargement a expiré

Les liens de téléchargement temporaires cessent de fonctionner au bout d’un moment.

**Que faire :** Appuyez sur **Mettre le lien à jour** pour coller un nouveau lien, ou sur **Recommencer** pour télécharger depuis le début.

Code : LINK_EXPIRED

### Le fichier a changé sur le serveur

Le fichier de ce lien diffère de celui que Maglev a commencé à télécharger.

**Que faire :** Appuyez sur **Recommencer** pour télécharger proprement la nouvelle copie.

Code : FILE_CHANGED

### Ce n’est pas un fichier

Le lien a ouvert une page web au lieu d’un fichier téléchargeable.

**Que faire :** Ouvrez-le dans le navigateur de Maglev pour trouver le fichier ou la vidéo sur la page.

Code : NOT_A_FILE

### La vérification du fichier a échoué

Le fichier téléchargé ne correspond pas à la somme de contrôle attendue.

**Que faire :** Essayez de télécharger à nouveau le fichier.

Code : CHECKSUM_MISMATCH

### Le téléchargement ne répond plus

Aucune donnée n’est arrivée pendant trop longtemps, et Maglev a mis le transfert en pause.

**Que faire :** Vérifiez votre connexion et appuyez sur **Reprendre**.

Code : STALLED

### Le lien a tenté d’atteindre votre réseau local

Maglev a bloqué une redirection vers un appareil de votre réseau domestique.

**Que faire :** Vérifiez la source du lien avant de réessayer.

Code : LOCAL_REDIRECT

### Lien bloqué

Maglev a refusé d’ouvrir ou de télécharger cette adresse.

**Que faire :** Vérifiez que le lien commence par `http://` ou `https://`.

Code : BLOCKED

### Ce lien de partage n’est pas pris en charge

Maglev ne peut pas lire automatiquement ce type de lien de partage cloud.

**Que faire :** Ouvrez-le dans le navigateur de Maglev et téléchargez le fichier directement.

Code : SHARE_UNSUPPORTED

### Ce lien de partage est privé

Le fichier ou le dossier est réservé aux utilisateurs connectés.

**Que faire :** Vérifiez que vous avez l’autorisation de le voir, ou ouvrez-le dans un navigateur.

Code : SHARE_PRIVATE

### Trop de requêtes vers ce site cloud

L’hébergeur cloud a temporairement ralenti les téléchargements depuis ce lien.

**Que faire :** Attendez un moment et appuyez sur **Reprendre**.

Code : SHARE_RATE_LIMITED

### Flux protégé

Ce flux vidéo ou audio est protégé par DRM et ne peut pas être enregistré.

**Que faire :** Maglev ne contourne pas la protection DRM.

Code : STREAM_PROTECTED

### Le format du flux n’est pas pris en charge

Maglev ne peut pas enregistrer ce format de flux.

**Que faire :** Essayez une autre qualité ou ouvrez la page dans le navigateur de Maglev.

Code : STREAM_UNSUPPORTED

### Impossible de réunir la vidéo et le son

Les deux parties ont été téléchargées, mais leur fusion en un seul fichier a échoué.

**Que faire :** Essayez une autre qualité ou libérez de l’espace de stockage.

Code : MUX_FAILED

### Aucune app ne peut ouvrir ce fichier

Aucune app installée sur votre téléphone ne gère ce type de fichier.

**Que faire :** Trouvez le fichier dans votre gestionnaire de fichiers ou installez une app qui l’ouvre.

Code : NO_APP
