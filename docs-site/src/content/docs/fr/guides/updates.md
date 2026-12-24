---
title: "Mettre à jour Maglev et la prise en charge vidéo"
description: "Mettez à jour l’app Maglev sur Android, la prise en charge vidéo yt-dlp et les listes de filtres ou de sources, et contrôlez les vérifications automatiques."
sidebar:
  order: 25
---

<div class="maglev-tldr">
  <strong>Réponse rapide :</strong> <strong>Réglages → Mises à jour</strong> regroupe les mises à jour de l’app, la prise en charge vidéo et les listes. Vérifiez maintenant, ou laissez Maglev vérifier une fois par jour.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/updates-01-app.webp" alt="Réglages des mises à jour : version de l’app 1.7, Vérifier les mises à jour (à jour), les trois modes de mise à jour avec Télécharger en Wi-Fi sélectionné, et les interrupteurs de vérification automatique." width="540" height="1200" loading="lazy" />
</figure>

Maglev se met à jour de trois façons distinctes. Chacune a sa propre ligne dans **Réglages → Mises à jour**.

## L’app

- **Version de l’app** affiche celle que vous utilisez.
- **Vérifier les mises à jour** cherche une version plus récente maintenant.
- **Quand une mise à jour est trouvée** choisit la suite : **Me prévenir**, **Télécharger en Wi-Fi, puis demander** ou **Installer automatiquement**.
- **Vérifier automatiquement** permet à Maglev de vérifier une fois par jour, même fermé.
- **Vérifier les mises à jour autrement** passe directement par GitHub quand les informations signées de mise à jour ne peuvent pas être vérifiées. Maglev vérifie quand même le fichier avant de l’installer, et vous confirmez l’installation.
- **Afficher les nouveautés après les mises à jour** active ou désactive la courte fenêtre Quoi de neuf.

Les mises à jour sont signées et vérifiées. Si Android demande d’autoriser l’installation d’apps depuis Maglev, autorisez-le pour cette source : Maglev n’installe que ce qu’il a téléchargé et vérifié.

N’installez Maglev que depuis [github.com/Kaos599/Maglev](https://github.com/Kaos599/Maglev) ou [harshdayal.dev/maglev](https://harshdayal.dev/maglev). Une copie compilée par quelqu’un d’autre ne peut pas se mettre à jour, et la page Mises à jour le dit avec un lien vers GitHub.

## Prise en charge vidéo

Les sites vidéo modifient leurs pages sans arrêt, donc Maglev met à jour sa prise en charge vidéo (yt-dlp) séparément :

1. Ouvrez **Réglages → Sites vidéo**.
2. **Vérifier maintenant** cherche une prise en charge vidéo plus récente et **Mettre à jour maintenant** l’installe.

Les mises à jour automatiques passent uniquement par le Wi-Fi. **Mettre à jour en données mobiles** les autorise aussi sur votre forfait, et une mise à jour manuelle peut utiliser les données mobiles puisque vous l’avez demandée.

## Listes

Les listes de blocage de publicités, les sources de recherche et les trackers sont des fichiers téléchargés : ils se mettent à jour sans mise à jour de l’app :

- **Mettre à jour les listes automatiquement** active ou désactive la vérification quotidienne.
- **Listes de filtres** indique leur dernière mise à jour. **Mettre à jour maintenant** les actualise.
- **Sources de recherche et trackers** fait la même chose pour la recherche de torrents.

Une liste qui ne peut pas être téléchargée est réessayée plus tard, et une liste cassée n’est jamais appliquée : Maglev garde la dernière liste valide.
