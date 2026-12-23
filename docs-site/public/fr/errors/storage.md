# Messages d’erreur de stockage

_Corrigez les erreurs de stockage de Maglev : espace insuffisant, limite FAT32 de 4 GB des cartes SD, dossier manquant, lecture seule ou autorisations Android._

Messages concernant l’enregistrement des fichiers, l’espace libre, les cartes SD ou les autorisations de dossier.

Voir aussi : [Où vont les fichiers](/maglev/docs/guides/storage-and-folders)

## Messages

### Stockage plein

Votre téléphone n’a plus assez d’espace libre pour ce téléchargement.

**Que faire :** Libérez de l’espace depuis la notice de stockage, ou supprimez d’anciens fichiers, puis reprenez.

Voir aussi : [Où vont les fichiers](/maglev/docs/guides/storage-and-folders)

Code : DISK_FULL

### Impossible d’enregistrer dans ce dossier

Android a retiré à Maglev l’accès au dossier de téléchargement choisi.

**Que faire :** Appuyez sur **Choisir à nouveau le dossier** et choisissez votre dossier.

Voir aussi : [Où vont les fichiers](/maglev/docs/guides/storage-and-folders)

Code : PERMISSION

### Le stockage n’est pas disponible

Le dossier ou la carte SD choisi est démonté ou déconnecté.

**Que faire :** Réinsérez la carte SD ou appuyez sur **Choisir à nouveau le dossier** pour revenir à `Download/Maglev`.

Voir aussi : [Où vont les fichiers](/maglev/docs/guides/storage-and-folders)

Code : STORAGE_UNAVAILABLE

### Le fichier est trop volumineux pour ce stockage

Les anciennes cartes SD FAT32 ne peuvent pas contenir un fichier de plus de 4 GB.

**Que faire :** Enregistrez plutôt le téléchargement dans le stockage interne (`Download/Maglev`).

Voir aussi : [Où vont les fichiers](/maglev/docs/guides/storage-and-folders)

Code : FILE_TOO_LARGE

### Impossible de copier le fichier dans votre dossier

Maglev a terminé le téléchargement, mais n’a pas pu le déplacer dans le dossier choisi.

**Que faire :** Vérifiez l’espace libre et les autorisations du dossier, puis appuyez sur **Réessayer**.

Code : COPY_FAILED
