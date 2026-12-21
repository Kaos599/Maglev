# Torrents et liens magnet

_Ce que sont les liens magnet et les fichiers .torrent, comment choisir des fichiers avant de télécharger, et comment contrôler le partage et les seeders._

**Réponse rapide :** Appuyez sur n’importe quel lien magnet ou fichier .torrent (ou partagez-le vers Maglev), cochez uniquement les fichiers voulus, puis appuyez sur **Télécharger**.

## Qu’est-ce qu’un torrent ou un lien magnet ?

Un **torrent** télécharge un fichier auprès d’autres personnes qui le possèdent déjà (**pairs**) au lieu d’un site web central. Un **lien magnet** est un lien court qui indique à Maglev quel torrent trouver. Maglev n’héberge aucun fichier ; la légalité d’un téléchargement dépend du contenu et de votre pays.

## Ajouter un torrent

1. Appuyez sur un lien magnet ou un fichier `.torrent` n’importe où, ou partagez-le vers **Maglev**.
2. Si c’est un lien magnet, attendez un instant que la liste des fichiers se charge.
3. Cochez uniquement les fichiers à enregistrer.
4. Vérifiez le dossier de destination et appuyez sur **Télécharger**.

Vous pouvez aussi ouvrir **Transferts → +** pour coller un lien magnet ou choisir un fichier `.torrent` enregistré sur votre téléphone.

## Gérer un torrent

Appuyez sur un torrent terminé dans **Transferts** pour ouvrir ses fichiers tout de suite. Pour un torrent actif ou en pause, ouvrez-le pour voir :

- **Fichiers :** progression par fichier et ce qui est sélectionné.
- **Pairs** et **Trackers :** à qui vous êtes connecté et l’état des trackers.
- **Pièces :** quelles parties du fichier sont arrivées.
- **Revérifier :** vérifie les fichiers sur le stockage si quelque chose a été déplacé ou semble incorrect.
- **Copier le magnet :** copie le lien magnet dans votre presse-papiers.

## Contrôler les données mobiles et le partage

- Activez **Arrêter une fois terminé** ou limitez la vitesse d’envoi dans [Vitesse et partage](/maglev/docs/settings#speed).
- Activez **Télécharger uniquement via un VPN** ou **Wi-Fi uniquement** dans [Réseau](/maglev/docs/settings#network).
- Configurez les ports, DHT et le chiffrement dans [Réseau avancé](/maglev/docs/settings#advanced-network).

Certains de ces termes ne vous sont pas familiers ? Consultez le [Glossaire](/maglev/docs/reference/glossary).

## Pourquoi mon torrent est-il bloqué ?

Un torrent est bloqué quand il n’a personne auprès de qui télécharger, qu’une règle le retient ou qu’il attend son tour. Maglev indique lequel sur la ligne ou la page du torrent : Personne ne partage, En attente du Wi-Fi, En file d’attente, Stockage plein ou Nécessite votre choix.

- **Connexion aux pairs ou En attente de pairs :** aucune donnée n’arrive encore. Un torrent a besoin d’au moins une personne qui le partage : laissez-le tourner ou essayez une autre copie.
- **Personne ne partage :** aucun pair n’a les fichiers, ou un magnet n’a trouvé personne pour envoyer sa liste de fichiers. Laissez-le tourner et réglez la durée d’attente de Maglev dans **Réglages → Vitesse et partage → Arrêter un torrent bloqué après**. Certaines annonces ne sont plus partagées ; la page du site ou le fichier `.torrent` peut encore fonctionner.
- **En file d’attente :** seuls les **Téléchargements actifs** tournent en même temps (3 par défaut). Attendez, ou augmentez ce nombre dans **Réglages → Vitesse et partage**.
- **En attente du Wi-Fi, du VPN, de la recharge, de la batterie ou de votre programmation :** la ligne indique la règle. Modifiez-la dans **Réglages → Réseau**, **Énergie** ou **Programmation**, ou appuyez sur **Reprendre quand même** quand l’option est proposée.
- **Stockage plein :** libérez de l’espace, puis reprenez.
- **Nécessite votre choix ou Fichiers modifiés :** ouvrez le torrent et appuyez sur **Revérifier**, ou choisissez à nouveau le dossier.
- **Vérification des fichiers ou Déplacement des fichiers :** Maglev travaille ; la barre montre la progression.

Un tracker hors service n’arrête pas un torrent à lui seul : le DHT et les autres trackers peuvent encore trouver des pairs, et l’onglet **Trackers** montre l’état de chacun.

## Où sont enregistrés mes fichiers torrent ?

Les torrents s’enregistrent dans le même dossier de téléchargement que le reste : `Download/Maglev` par défaut, puis un dossier par type quand **Trier par type** est activé. Un torrent avec plusieurs fichiers obtient son propre dossier, nommé d’après lui, et le plus gros fichier coché décide du dossier de type.

Sur l’écran **Ajouter un torrent**, la ligne Enregistrer dans indique la destination exacte avant que vous appuyiez sur **Télécharger**. Ensuite, ouvrez le torrent dans **Transferts** : sa page affiche le dossier avec **Ouvrir le dossier**. **Réglages → Stockage** change le dossier par défaut, et un dossier choisi pour un torrent est utilisé tel quel.

## Débloquer un torrent

Les torrents ont besoin d’au moins une personne qui partage les fichiers. Si un torrent ne démarre jamais ou perd ses fichiers, consultez [Messages d’erreur des torrents](/maglev/docs/errors/torrents) ou [Problèmes courants](/maglev/docs/troubleshooting/common-problems).
