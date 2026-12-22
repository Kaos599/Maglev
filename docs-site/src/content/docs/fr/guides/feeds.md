---
title: "Flux RSS et téléchargement automatique"
description: "Abonnez-vous à des flux RSS dans Maglev sur Android, filtrez les éléments avec des règles de titre et mettez en file automatiquement épisodes et sorties correspondants."
sidebar:
  order: 14
---

**Flux RSS** suit des adresses RSS ou Atom, comme le flux de sortie d’une série, et ajoute ce qui correspond à vos règles. Il continue de fonctionner après la fermeture de l’app.

## Configurer un flux

1. Activez l’onglet **Flux RSS** dans **Réglages → Apparence → Onglets** s’il est masqué.
2. Ouvrez **Réglages → Téléchargement automatique** et ajoutez une adresse de flux.
3. Ajoutez une règle : une règle correspond à des mots comme un nom de série ou une résolution.
4. Choisissez l’intervalle **Vérifier toutes les** et si Maglev télécharge automatiquement les nouveaux éléments.
5. Appuyez sur **Vérifier maintenant** pour lancer une vérification immédiate.

L’onglet **Flux RSS** liste chaque flux avec son état, et **Ouvrir Flux RSS** vous y emmène depuis les Réglages.

## Les règles décident de ce qui est ajouté

Une règle contient des mots à faire correspondre. Un élément qui correspond à toutes les règles est ajouté comme n’importe quel autre torrent ; un élément qui n’en correspond à aucune est listé mais pas ajouté. Utilisez une règle pour le nom de la série et une autre pour une qualité si vous ne voulez que du 1080p.

**Ignorer les épisodes que j’ai déjà** empêche le même numéro d’épisode d’être ajouté deux fois. Une série nommée seulement par une année, comme `1923`, garde son nom.

## Ce qu’une sauvegarde contient

Les adresses des flux, leurs règles et la liste des éléments déjà vus sont enregistrées dans **Flux, règles et titres surveillés** quand vous exportez une sauvegarde. Voir [Sauvegarde et restauration](/maglev/docs/guides/backup-and-restore).

## Si un flux s’arrête

- Ouvrez l’onglet Flux RSS et lisez sa ligne d’état.
- Vérifiez que l’adresse s’ouvre dans un navigateur.
- Appuyez une fois sur **Vérifier maintenant**.
- Certains flux nécessitent une autre adresse (le lien RSS, pas le site web).
