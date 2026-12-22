---
title: "Contribuer à la documentation"
description: "Signalez une erreur dans la documentation Maglev, modifiez une page Markdown ou MDX, lancez les générateurs et le contrôle de voix, et construisez le site de docs."
sidebar:
  order: 2
---

La documentation de Maglev se trouve dans `docs-site/` du [dépôt Maglev](https://github.com/Kaos599/Maglev). Elle est écrite en Markdown et MDX, construite avec Astro et Starlight, et publiée sur [harshdayal.dev/maglev/docs](https://harshdayal.dev/maglev/docs).

## Signaler une erreur

Ouvrez un ticket sur [GitHub](https://github.com/Kaos599/Maglev/issues) avec l’adresse de la page, la phrase qui est fausse et ce que vous attendiez. Une capture d’écran aide. Si vous connaissez déjà la correction, vous pouvez aller directement à une pull request.

## Modifier une page

Chaque page a un lien **Modifier la page** qui l’ouvre sur GitHub. Modifiez le fichier là-bas et ouvrez une pull request vers `dev`. Limitez un changement à une page et une raison, pour qu’il soit facile à relire.

## Ne modifiez pas les pages générées

Certaines pages sont générées et commencent par un commentaire qui nomme le script qui les écrit. Votre modification serait écrasée par le prochain `npm run gen`. Modifiez plutôt la source :

- `docs-site/data/settings-notes.yaml` pour les descriptions, valeurs par défaut et astuces des réglages
- `docs-site/data/error-notes.yaml` pour les messages d’erreur et ce qu’il faut faire
- `docs-site/data/sites-extra.yaml` pour les notes sur les sites pris en charge

Les autres pages générées suivent l’app : ses réglages, codes d’erreur, hôtes pris en charge, astuces et notes de version. Quand l’app change, lancez `npm run gen` et commitez le résultat.

## Voix et style

Écrivez en anglais simple et calme, à une seule personne, au présent. Nommez les boutons et les réglages exactement tels qu’ils apparaissent, en **gras**. Gardez les phrases courtes et une seule idée par phrase. Dites ce qui s’est passé et quoi faire ensuite. Pas de points d’exclamation, pas de mots marketing, pas de remplissage, et pas de jargon comme les détails internes du moteur ou les hachages bruts sur les pages utilisateur. Gardez les affirmations légales neutres : Maglev n’héberge rien, et la légalité d’un téléchargement dépend du contenu et de votre pays.

## Construire et vérifier localement

Vous avez besoin de Node 22.23.4 ou version ultérieure. Depuis la racine du dépôt :

```bash
cd docs-site
npm ci
npm run gen
npm run lint:voice
npm run build
```

- `npm ci` installe les dépendances épinglées.
- `npm run gen` régénère les pages générées. Relancez-le après avoir modifié un fichier de notes.
- `npm run lint:voice` vérifie les pages écrites à la main pour les mots interdits et les règles de style.
- `npm run build` vérifie que les pages générées sont à jour, lance le contrôle de voix, puis construit le site et ses liens.

`npm run dev` sert le site pendant que vous écrivez, et `npm run preview` sert la copie construite. Si vous ne changez que la prose, `npm run lint:voice` est la vérification rapide.

## Contribuer à l’app

Pour les changements de code de Maglev lui-même, lisez [CONTRIBUTING.md](https://github.com/Kaos599/Maglev/blob/dev/CONTRIBUTING.md) et le manuel public, en commençant par [handbook/README.md](https://github.com/Kaos599/Maglev/blob/dev/handbook/README.md). Il couvre l’architecture, les tests, les machines à états et ce qui rend une pull request facile à fusionner.
