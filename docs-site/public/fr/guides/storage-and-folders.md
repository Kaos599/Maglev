# Où vont les fichiers téléchargés

_Retrouvez vos fichiers dans Download/Maglev, choisissez un autre dossier ou une carte SD sur Android, et évitez la limite FAT32 de 4 GB._

**Réponse rapide :** Par défaut, Maglev enregistre tout dans Download/Maglev sur votre téléphone, pour que les gestionnaires de fichiers et les galeries le voient tout de suite.

## Où est passé mon téléchargement ?

Les téléchargements terminés sont dans `Download/Maglev`, sauf si vous avez changé le dossier ou en avez choisi un pour ce téléchargement. Avec **Trier par type** activé, ils sont un niveau plus bas, dans **Videos**, **Music**, **Documents**, **Archives**, **Apps**, **Images** ou **Other**. Ouvrez l’élément dans **Transferts** et appuyez sur **Ouvrir le dossier** pour le voir.

S’il n’y est pas :

- **Encore en téléchargement :** il est dans **Transferts**, pas encore dans le dossier. Un torrent terminé peut afficher **Déplacement des fichiers** pendant qu’il est rangé.
- **Vous avez choisi un dossier :** un dossier choisi pour un téléchargement est utilisé tel quel, sans dossiers de type.
- **L’accès au dossier a été perdu :** Maglev enregistre dans le stockage de l’app et la page Stockage le dit. Choisissez à nouveau le dossier.
- **Le fichier a été supprimé en dehors de Maglev :** l’élément indique **Fichier supprimé en dehors de Maglev** et propose **Télécharger à nouveau**.

**Réglages → Stockage** affiche le dossier de téléchargement actuel et les noms des dossiers de type.

  ![Réglages du stockage : Download/Maglev, Changer de dossier, Trier par type activé, et les dossiers de type Videos, Music, Documents, Archives, Apps, Images et Other.](/maglev/docs/screens/storage-and-folders-01.webp)

## Dossier par défaut

Les téléchargements vont dans `Download/Maglev`, sur le stockage interne. Sur une nouvelle installation, **Trier par type** est aussi activé, donc les fichiers terminés vont en plus dans un dossier de leur genre : **Videos**, **Music**, **Documents**, **Archives**, **Apps**, **Images** ou **Other**. Désactivez-le, ou renommez ses dossiers, dans **Réglages → Stockage**.

## Choisir un autre dossier

1. Ouvrez **Réglages → Stockage**.
2. Appuyez sur **Changer de dossier**.
3. Choisissez un dossier avec le sélecteur d’Android et accordez l’accès.

Un dossier choisi pour un téléchargement est utilisé tel quel, sans dossiers de type.

## Libérer de l’espace

Maglev vérifie l’espace libre et met les téléchargements en pause avant que votre téléphone ne soit plein. Le cas échéant, la notice de stockage propose **Libérer de l’espace**. Le même écran s’ouvre depuis la page d’un torrent. Il montre l’espace libre actuel, la quantité que Maglev garde libre pour votre téléphone, et vos téléchargements terminés du plus gros au plus petit, pour supprimer ceux dont vous n’avez plus besoin. Supprimer un téléchargement efface ses fichiers, et l’écran confirme d’abord la taille totale.

## Pourquoi je ne peux pas enregistrer sur ma carte SD ?

Une carte SD formatée en **FAT32** ne peut pas contenir un seul fichier de plus de **4 GB**. Maglev ne refuse pas un téléchargement plus gros au départ, donc vous le découvrez tard. La plupart des cartes reçoivent chaque fichier par copie à la fin de son téléchargement : cette copie échoue, Maglev garde le fichier terminé sur votre téléphone et affiche **Impossible d’enregistrer dans votre dossier**, puis il retente la copie quand vous choisissez à nouveau le dossier ou quand Maglev redémarre. Quand Maglev écrit directement sur la carte, le téléchargement s’arrête plutôt à 4 GB avec **Le fichier est trop volumineux pour ce stockage**. Enregistrez les gros fichiers sur le stockage interne (`Download/Maglev`) ou utilisez une carte formatée en exFAT. Vérifiez aussi qu’Android donne toujours à Maglev l’accès au dossier choisi sur la carte.

- **Le fichier dépasse 4 GB :** la limite est par fichier, pas par carte. Utilisez le stockage interne ou une carte formatée en exFAT.
- **La carte a été retirée ou l’accès a été coupé :** Maglev met le téléchargement en pause et propose **Choisir à nouveau le dossier**.
- **Le dossier est en lecture seule ou non inscriptible directement :** choisissez un autre dossier dans **Réglages → Stockage → Changer de dossier**.
- **La carte est pleine :** libérez de l’espace depuis la notice de stockage, ou supprimez des téléchargements terminés.

Maglev n’écrit que dans les dossiers qu’Android l’autorise à utiliser. Choisissez le dossier de la carte avec le sélecteur d’Android et accordez l’accès ; Maglev y écrit alors directement quand il peut, et sinon copie chaque fichier à la fin de son téléchargement.

## Se débloquer

Consultez [Messages d’erreur de stockage](/maglev/docs/errors/storage) pour les codes comme `DISK_FULL`, `PERMISSION`, `STORAGE_UNAVAILABLE` et `FILE_TOO_LARGE`.
