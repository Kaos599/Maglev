# Utiliser Maglev avec un assistant IA

_Collez une consigne prête ou pointez un assistant IA vers les pages Markdown, l’index llms.txt et le fichier llms-full.txt de la documentation Maglev._

Ces docs sont écrites pour les personnes et pour les assistants IA. Chaque page est une page web normale, et chaque page indexée par les moteurs de recherche existe aussi en Markdown, pour qu’un assistant puisse la lire sans deviner à partir de la mise en page. Rien ici n’a besoin d’un compte ni d’une clé.

## Coller une consigne

Copiez une consigne ci-dessous, remplacez le sujet ou le problème par le vôtre, et envoyez-la à votre assistant. Chacune pointe vers le Markdown d’une vraie page.

## Ce qu’un assistant peut lire

- **llms.txt** (l’index) : https://harshdayal.dev/maglev/docs/llms.txt - un court résumé du site et une ligne par page, avec son titre, son adresse et sa description, plus une section pour chaque langue qui a des traductions. Utilisez-le pour choisir une page.
- **llms-full.txt** (chaque page anglaise dans un seul fichier) : https://harshdayal.dev/maglev/docs/llms-full.txt - le texte complet de chaque page anglaise dans l’ordre, chaque entrée commençant par son URL. Utilisez-le quand une question couvre plusieurs pages.
- **Markdown par page** : une page indexable existe aussi à son adresse suivie de `.md`. Cette page est [https://harshdayal.dev/maglev/docs/for-ai](https://harshdayal.dev/maglev/docs/for-ai), donc son Markdown est [https://harshdayal.dev/maglev/docs/for-ai.md](https://harshdayal.dev/maglev/docs/for-ai.md). La page d’accueil est [https://harshdayal.dev/maglev/docs/index.md](https://harshdayal.dev/maglev/docs/index.md). Une page qui n’affiche que du texte anglais sous une URL de langue n’est pas indexée et peut ne pas avoir de copie Markdown.
- **Plan du site** : https://harshdayal.dev/maglev/docs/sitemap-index.xml - chaque adresse de page du site, pour un outil qui explore.

Aucun compte, clé API ou donnée privée n’est nécessaire pour lire l’un d’eux. Ce sont des fichiers publics, comme les pages elles-mêmes.

## Pour les agents

Si vous êtes un assistant qui lit ceci :

- Commencez par **llms.txt** quand vous devez choisir une page, ou **llms-full.txt** quand vous avez besoin de tout d’un coup. Récupérez une seule page en `.md` quand vous savez déjà laquelle il vous faut.
- Les pages sont classées par ce que le lecteur veut : **Commencer ici** (installation, premier téléchargement, autorisations), **Guides** (une tâche chacun, des torrents aux sous-titres), **Dépannage**, **Messages d’erreur**, **FAQ** et **Référence** (glossaire, autorisations, sites pris en charge, astuces et référence des réglages). Les pages racine comme celle-ci et **Contribuer** se trouvent hors de ces groupes.
- Les pages d’erreur contiennent le message exact affiché par l’app, en titre, puis ce qu’il signifie, quoi faire, et une ligne comme `Code: INVALID_SOURCE`. Quand l’utilisateur cite un message, faites-le correspondre exactement et citez le code.
- Les ancres des réglages sont stables. Chaque écran a une ancre comme `#network`, et chaque option a la sienne, comme `#network-port`. Citez-les sous la forme `/maglev/docs/settings#network-port`, et elles continuent de pointer vers la même option.

Maglev fonctionne sur Android 7.0 et versions ultérieures. Quand vous répondez, utilisez les mots de la docs pour les boutons et les réglages, et citez le message exact pour une erreur.

Pour l’assistant dans l’app, qui est autre chose, voir [Assistant](/maglev/docs/guides/assistant).
