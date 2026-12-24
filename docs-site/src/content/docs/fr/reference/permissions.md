---
title: "Autorisations Android utilisées par Maglev"
description: "Toutes les autorisations Android déclarées par Maglev, la fonction qui en a besoin, comment les désactiver, et celles que Maglev ne demande jamais."
sidebar:
  order: 4
---

Maglev ne demande que les autorisations dont un téléchargeur a besoin. La plupart sont des autorisations normales, qu’Android accorde à l’installation sans rien demander. Une demande ne s’affiche que pour les notifications (Android 13 et versions ultérieures), le stockage (Android 10 et versions antérieures) et l’exemption de batterie quand vous appuyez sur **Autoriser** au premier lancement.

## Ce que Maglev déclare

| Autorisation | Pourquoi Maglev l’utilise |
| --- | --- |
| `INTERNET` | Télécharge des fichiers et des torrents, ouvre les pages vidéo et vérifie les nouvelles versions. |
| `ACCESS_NETWORK_STATE` | Lit si vous êtes en ligne et si la connexion est en Wi-Fi ou en données mobiles, pour appliquer Wi-Fi uniquement et les autres règles réseau. |
| `CHANGE_NETWORK_STATE` | Permet à Boost de demander une connexion en données mobiles pendant qu’un téléchargement utilise aussi le Wi-Fi, pour que les deux tournent ensemble. |
| `ACCESS_WIFI_STATE` | Lit si vous êtes en Wi-Fi, pour Wi-Fi uniquement, et garde le verrou Wi-Fi pendant le téléchargement. Elle ne lit pas le nom de votre réseau. |
| `WAKE_LOCK` | Garde le processeur et le Wi-Fi éveillés pendant un téléchargement, pour qu’il ne soit pas coupé quand l’écran s’éteint. |
| `FOREGROUND_SERVICE` | Exécute les téléchargements dans un service de premier plan avec une notification, pour qu’Android ne les arrête pas quand vous quittez l’app. |
| `FOREGROUND_SERVICE_DATA_SYNC` | Déclare le type de service pour déplacer des données en arrière-plan. |
| `FOREGROUND_SERVICE_SPECIAL_USE` | Déclare le type de service pour le transfert pair à pair sur Android 14 et versions ultérieures, sans limite de six heures. |
| `POST_NOTIFICATIONS` | Affiche la progression des téléchargements, les avis de fin et la notification du service. Sur Android 13 et versions ultérieures, Android demande l’accord avant que Maglev puisse les afficher. |
| `REQUEST_IGNORE_BATTERY_OPTIMIZATIONS` | Ouvre l’écran des réglages de batterie au premier lancement, pour que vous puissiez laisser Maglev continuer à tourner. Android affiche sa propre confirmation. |
| `WRITE_EXTERNAL_STORAGE` | Enregistre les fichiers terminés dans Download/Maglev sur Android 10 et versions antérieures. Elle est limitée à ces versions, donc les Android plus récents ne la demandent pas. |

Le module du moteur déclare aussi deux autorisations normales : `RECEIVE_BOOT_COMPLETED`, pour relancer les téléchargements inachevés après un redémarrage ou une mise à jour de l’app, et `POST_PROMOTED_NOTIFICATIONS`, pour que la notification de téléchargement apparaisse comme une Live Update sur Android 16 et versions ultérieures.

## Autorisations du programme de mise à jour

Le programme de mise à jour intégré ajoute ces autorisations au manifeste. Une version destinée à une boutique retire le programme de mise à jour et ces autorisations, car la boutique installe elle-même les mises à jour.

| Autorisation | Pourquoi le programme de mise à jour l’utilise |
| --- | --- |
| `REQUEST_INSTALL_PACKAGES` | Transmet un APK Maglev téléchargé à l’installateur d’Android. |
| `UPDATE_PACKAGES_WITHOUT_USER_ACTION` | Permet à une mise à jour du même installateur de sauter l’écran de confirmation sur Android 12 et versions ultérieures. |
| `ENFORCE_UPDATE_OWNERSHIP` | Permet au programme de mise à jour de revendiquer la propriété de la mise à jour sur Android 14 et versions ultérieures, pour qu’Android l’accepte. |

## Ce que Maglev ne demande pas

Maglev ne demande jamais la localisation. Il ne demande pas non plus les autorisations de contacts, d’appareil photo, de micro, de téléphone, de SMS ou de superposition. Les autorisations de superposition (`SYSTEM_ALERT_WINDOW`), biométriques (`USE_BIOMETRIC`) et d’empreinte digitale (`USE_FINGERPRINT`) sont explicitement bloquées, donc elles restent hors de l’app même si une bibliothèque les demande. Maglev n’en utilise aucune.
