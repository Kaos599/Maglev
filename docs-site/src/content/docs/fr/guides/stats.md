---
title: "Statistiques et historique des téléchargements"
description: "Consultez ce que vous avez téléchargé dans Maglev, les données économisées, la répartition par source et les records, et choisissez combien de temps garder l’historique."
sidebar:
  order: 28
---

<div class="maglev-tldr">
  <strong>Réponse rapide :</strong> Statistiques additionne ce que vous avez téléchargé sur ce téléphone : octets, temps, sources, vitesses, publicités bloquées et records. Rien ne quitte le téléphone.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/stats-01-overview.webp" alt="Statistiques sur Semaine et Vue d’ensemble : 0 B téléchargés, le graphique en ville de pixels avec le train sur aujourd’hui, et les tuiles Terminés, Temps passé, Lieu principal et Bloqués." width="540" height="1200" loading="lazy" />
</figure>

Statistiques est le registre de vos téléchargements sur ce téléphone : combien est arrivé, d’où, à quelle vitesse, et ce que le navigateur a bloqué. Il est lu dans des tables locales, et rien n’est envoyé nulle part.

## Ce que Statistiques compte

Maglev garde une ligne pour chaque téléchargement terminé : taille, durée, octets Wi-Fi et mobiles, nouvelles tentatives, type, nom de fichier, source, nom du site (hôte uniquement), format et durée. Les lignes sont conservées un an.

Il garde aussi les totaux quotidiens (octets, terminés, échoués, temps passé, et publicités et traqueurs bloqués dans un seul chiffre global) et les totaux mensuels, où les lignes de plus d’un an sont fusionnées.

Les noms de fichiers restent sur le téléphone. Les adresses de pages, les titres de pages et les mots recherchés ne sont jamais conservés.

## Choisir une période

Choisissez **Semaine**, **Mois**, **Année** ou **Tout** en haut. Une semaine commence le lundi. Les flèches reculent ou avancent d’une période, en s’arrêtant au premier jour enregistré et à aujourd’hui. Pour une semaine, un mois ou une année, le grand nombre est ce que vous avez téléchargé sur cette période, comparé à la période précédente.

## Les six sections

Six pastilles se trouvent sous la période : **Vue d’ensemble**, **Cargaison**, **Enregistré**, **Vitesse**, **Bloqueur** et **Records**.

- **Vue d’ensemble** est la ville de pixels. Chaque bâtiment représente un jour (Semaine et Mois), une semaine (Année) ou un mois (Tout) ; plus il est haut, plus on a téléchargé. Faites glisser le train sur les rails, ou utilisez les flèches, pour en lire un. Les quatre tuiles en dessous ouvrent leurs sections : **Terminés** (avec les échoués), **Temps passé** à télécharger, **Lieu principal** (sa part des octets terminés) et **Bloqués** (publicités et traqueurs).
- **Cargaison** montre d’où viennent les téléchargements terminés : **Torrents**, **Sites vidéo**, **Liens de fichiers**, **Navigateur**, **Debrid**, **Partagés à Maglev**, ou **Inconnu** pour les plus anciens. Passez entre **Taille** et **Nombre**. **Principales stations** classe les sites de la même façon ; un torrent n’a pas de site et est exclu.
- **Enregistré** montre ce qu’étaient les téléchargements : le temps de **Vidéo** venu des sites vidéo, les **Chansons** et albums, les **Photos**, et les **Autres fichiers**. Il liste aussi les recordmans comme **Le plus gros** et **La plus longue attente**, sans afficher de noms, et la **Qualité et le format** que vous choisissez le plus.
- **Vitesse** montre votre vitesse maximale, la vitesse moyenne par source, et le mode Boost quand vous l’avez utilisé, réparti entre octets **Wi-Fi** et **Mobile**. **Jour et heure les plus chargés** est une carte thermique que vous pouvez toucher ou faire glisser, et un histogramme regroupe les téléchargements par vitesse en MB/s.
- **Bloqueur** compte ce que le bloqueur de publicités du navigateur a arrêté : **Pubs**, **Traqueurs** et avis de cookies, au total et jamais par site. **Données non chargées** et **Temps non attendu** sont des estimations, environ 24 KB et 0.3 seconde par requête bloquée, et **Comment fonctionnent les estimations** explique le calcul.
- **Records** contient votre série, les tickets de jalon comme vos premiers 100 GB ou 1 000 téléchargements (les verrouillés montrent la progression), la carte **Bilan de l’année**, et le **Tableau des départs** de chiffres bruts pour la période.

## Garder les statistiques, ou les oublier

Le menu ⋮ ouvre **Options des statistiques** :

- **Conserver les statistiques** active ou désactive le comptage. Désactivé, rien de nouveau n’est enregistré ; ce qui est conservé reste jusqu’à ce que vous l’oubliiez.
- **Partager la carte de l’année** apparaît quand la carte de l’année est proposée.
- **Ce que Statistiques conserve** liste ce qui est stocké et pendant combien de temps.
- **Oublier l’historique** supprime chaque téléchargement, jour et mois enregistré après confirmation. Vos fichiers téléchargés restent, et c’est irréversible.

Avec les statistiques désactivées, l’écran affiche **Les statistiques sont désactivées** et un bouton **Activer les statistiques**.

## Bilan de l’année

Du 1er décembre au 31 janvier, Maglev propose une carte pour l’année : **Partager la carte** dans **Records**, ou **Partager la carte de l’année** dans le menu ⋮. Choisissez ce qu’elle montre sous **Afficher sur la carte**, puis appuyez sur **Partager l’image**. L’image est dessinée sur le téléphone et ne part que lorsque vous choisissez une app dans la feuille de partage d’Android. Elle contient des montants et au plus un nom de site, jamais de titres, de noms de fichiers, d’adresses de pages ou de mots recherchés.

## Statistiques dans une sauvegarde

Dans **Réglages → Sauvegarde et restauration**, activez **Inclure les statistiques** avant d’exporter. À la restauration, l’aperçu a aussi un interrupteur **Statistiques**. Les statistiques comprennent les noms de ce que vous avez téléchargé et les sites d’où cela venait, donc laissez-les de côté si vous ne voulez pas partager ce fichier.
