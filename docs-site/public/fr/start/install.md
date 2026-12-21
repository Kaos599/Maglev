# Installer Maglev sur Android

_Installez Maglev sur Android 7.0 ou plus en moins d'une minute, choisissez le bon APK pour votre téléphone, vérifiez la clé de signature et restez à jour._

**Réponse rapide :** Téléchargez Maglev-v1.7-universal.apk (compatible avec n'importe quel téléphone sous Android 7.0 ou version ultérieure), ouvrez-le et appuyez sur **Installer**. Gratuit, open source et sans compte.

## Installer en 4 étapes

1. Ouvrez la [page de téléchargement de Maglev](https://harshdayal.dev/maglev#install) ou la [dernière version sur GitHub](https://github.com/Kaos599/Maglev/releases/latest).
2. Téléchargez l'APK recommandé pour votre téléphone (la plupart des téléphones utilisent `arm64-v8a` ; en cas de doute, choisissez `universal`).
3. Ouvrez le fichier téléchargé et appuyez sur **Installer**. Si Android le demande, autorisez votre navigateur ou votre gestionnaire de fichiers à installer des apps depuis cette source.
4. Ouvrez **Maglev** et suivez les écrans du premier lancement pour autoriser les notifications et choisir votre dossier de téléchargement.

## Ne faites confiance qu'aux sources officielles

N'installez Maglev que depuis [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) ou [harshdayal.dev/maglev](https://harshdayal.dev/maglev).

Maglev est une app Android pour téléphones, tablettes, Chromebooks et émulateurs, sous Android 7.0 ou version ultérieure. L'app Android est le seul Maglev officiel.

## Mises à jour

Ouvrez **Réglages → Mises à jour → Vérifier les mises à jour** dans Maglev pour installer les nouvelles versions. La prise en charge vidéo (yt-dlp) se met à jour séparément en Wi-Fi dans **Réglages → Sites vidéo**.

## Options avancées

  ### Quel fichier APK choisir ? (téléchargements plus légers)

Chaque version sur GitHub comprend quatre fichiers. Version actuelle : **1.7**.

        Fichier
        Choisissez-le pour

      - `Maglev-v1.7-arm64-v8a.apk`: Most phones from the last six years
- `Maglev-v1.7-armeabi-v7a.apk`: Older 32-bit phones
- `Maglev-v1.7-x86_64.apk`: Chromebooks and emulators
- `Maglev-v1.7-universal.apk`: Any device, if you are not sure

  ### Mise à jour automatique avec Obtainium

Si vous utilisez Obtainium, ajoutez l'URL de ce dépôt pour suivre les versions automatiquement :

  ```
https://github.com/Kaos599/Maglev
```

  ### Vérifier que le fichier est authentique (empreinte SHA-256)

Chaque APK Maglev officiel est signé avec le même certificat. Son empreinte SHA-256 est :

  ```
c8e15bd47fb39fb2248d8b501a677e61be564d52ba535e31a1608564e35df3c4
```

Vous pouvez aussi comparer le hachage du fichier avec SHA256SUMS sur la page de la version GitHub, ou lancer apksigner verify --print-certs &lt;file.apk&gt;.
