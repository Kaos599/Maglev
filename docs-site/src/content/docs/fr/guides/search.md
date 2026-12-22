---
title: "Rechercher dans les sources de torrents"
description: "Recherchez dans les sources de torrents activées dans Maglev, triez et filtrez les résultats par taille ou seeders, et connectez votre propre serveur Jackett ou Prowlarr."
sidebar:
  order: 12
---

<div class="maglev-tldr">
  <strong>Réponse rapide :</strong> Tapez un titre dans l’onglet <strong>Recherche</strong>. Maglev interroge chaque source activée et fusionne les résultats.
</div>

<figure class="maglev-shot">
  <img src="/maglev/docs/screens/search-01-empty.webp" alt="L’onglet Recherche : le champ du nom, les pastilles Tous, Films, Séries, Animés et Musique, et Rechercher dans 6 sources à la fois avec Ajouter des sources." width="540" height="1200" loading="lazy" />
</figure>

L’onglet **Recherche** cherche dans les sources de torrents que vous avez activées dans **Réglages → Sources de recherche**.

## Rechercher et filtrer

Tapez un titre et lancez la recherche. Au-dessus des résultats, vous voyez combien ont été trouvés et une ligne sur les sources.

- **Meilleure correspondance** (par défaut) place d’abord les résultats qui contiennent tous les mots saisis, puis les plus partagés.
- **Les plus partagés** trie par seeders.
- Le curseur de taille masque les résultats trop petits ou trop gros, et **Taille personnalisée** accepte une plage exacte comme 1.5 GB à 4 GB.
- **Masquer les torrents que personne ne partage** retire les résultats sans seeder.
- **Réinitialiser** rétablit le tri par défaut.

Appuyez sur un résultat pour ouvrir **Ajouter un torrent** avec sa liste de fichiers, ou utilisez son menu pour copier ou partager le magnet sans l’ajouter.

## Sources

- **Afficher les sources adultes** garde les sources 18+ masquées jusqu’à ce que vous l’activiez. Leurs résultats apparaissent alors sous la pastille **Adulte** ; **Inclure les résultats adultes dans Tous** les mêle aux résultats normaux.
- **Avertir pour les sources risquées** marque les résultats provenant de sources connues pour de mauvais envois.
- Une source qui échoue à plusieurs reprises se repose quelques minutes et cesse de ralentir la recherche.
- **Effacer les contrôles anti-robot** oublie les vérifications « Je ne suis pas un robot » qu’un site avait retenues.
- Les livres gratuits de Project Gutenberg et les livres audio de LibriVox sont aussi des sources. Ils s’ouvrent comme des téléchargements de fichiers ordinaires, pas comme des torrents.

## Jackett et Prowlarr

Si vous avez votre propre indexeur, ajoutez son adresse Torznab dans **Réglages → Sources de recherche**. Ses résultats apparaissent à côté des sources publiques.

## Les sources se mettent à jour seules

La liste des sources est signée et mise à jour sans mise à jour de l’app. Consultez l’heure sous **Réglages → Mises à jour → Sources de recherche et trackers**, ou appuyez dessus pour vérifier maintenant.

## Pourquoi aucun résultat ?

La plupart des recherches vides viennent des sources, des filtres ou des mots : une source désactivée ou qui n’a pas répondu ne peut rien renvoyer, et les filtres de taille, de seeders et de source peuvent masquer ce qui est arrivé. Lisez la ligne des sources sous le compteur, puis assouplissez les filtres ou activez plus de sources.

- Essayez moins de mots, plus courts.
- Activez plus de sources.
- Consultez la ligne des sources : un site qui n’a pas répondu y est nommé avec sa raison. Appuyez dessus pour voir quelles sources ont échoué et pourquoi (pas de connexion, pas de réponse à temps, contrôle anti-robot ou vérification rapide nécessaire).
- Augmentez **Attendre les sources lentes** dans **Réglages → Sources de recherche** si un site lent arrive systématiquement en retard.
- Les résultats adultes nécessitent **Afficher les sources adultes** activé, puis la pastille **Adulte** ou **Inclure les résultats adultes dans Tous**.
- Effacez la plage de taille et le filtre de source, et désactivez **Masquer les torrents que personne ne partage**, dans **Trier et filtrer**.
- **Uniquement les uploaders de confiance** masque les envois ordinaires sur The Pirate Bay ; désactivez-le dans **Réglages → Sources de recherche** pour les voir.
- Choisissez **Tous** si la pastille de catégorie (Films, Séries, Animés, Musique) n’a aucune source qui la couvre.
