# Référence des réglages de Maglev

_Index complet des 39 écrans de Réglages et des 245 options de Maglev pour Android, avec des explications simples et les valeurs par défaut._

Utilisez la zone de recherche en haut de l’onglet **Réglages** dans Maglev pour aller directement à n’importe quelle option et la mettre en évidence. Cette page liste les 245 options des 39 écrans.

## About

| Option | Rubrique | Remarques |
|---|---|---|
| Help and guides | General | Ouvre le guide d’utilisation de Maglev dans votre navigateur. |
| Report a bug | General | Ouvre le formulaire de bug de GitHub avec la version de l’app et les détails du téléphone préremplis. Incluez le journal de débogage ou le rapport de plantage quand vous pouvez. |
| Export debug log | General | Crée un journal de débogage et ouvre la feuille de partage, après un avertissement indiquant qu’il peut contenir des noms de fichiers et des adresses de sites. Utilisez-le pour signaler un bug, et partagez-le uniquement avec quelqu’un de confiance. |
| Built by Kaos | General | Crédite le développeur, Kaos, et ouvre le code source de Maglev sur GitHub. |
| Reddit community | General | Ouvre r/MaglevDownloader, la communauté Maglev sur Reddit. |
| Support Maglev | General | Ouvre les moyens de soutenir Maglev : GitHub Sponsors, Ko-fi et UPI. Utilisez-le si vous voulez aider à garder Maglev gratuit et sans publicité. |
| Clear crash log | General | Supprime le journal de plantage enregistré sur ce téléphone. Il ne s’affiche que quand un journal de plantage existe. |
| Website | General | Ouvre le site de Maglev dans votre navigateur. Il n’apparaît que quand la version inclut une adresse de site. |
| Privacy policy | General | Ouvre la politique de confidentialité dans votre navigateur. Elle n’apparaît que quand la version inclut une adresse de politique de confidentialité. |
| Open-source license | General | Affiche GPL-3.0 et ouvre la page des licences. |
| Source code on GitHub | General | Ouvre le code source de Maglev sur GitHub. |
| Copy crash report | General | Copie le rapport de plantage pour que vous puissiez le coller dans un rapport de bug. Il ne s’affiche que quand un journal de plantage existe. |
| Clear slow start notes | General | Supprime les notes de démarrage lent enregistrées. |
| Copy slow start report | General | Copie le rapport de démarrage lent dans le presse-papiers, prêt à coller dans un rapport de bug. |

## Adding and finishing

| Option | Rubrique | Remarques |
|---|---|---|
| Close when done | When downloads finish | Ferme Maglev après la fin du dernier téléchargement. Par défaut : Désactivé. |
| Resume after restart | When downloads finish | Reprend les téléchargements après le redémarrage du téléphone ou une mise à jour de Maglev. Par défaut : Activé. |
| Start shared links right away | Adding downloads | Démarre tout de suite les magnets, fichiers torrent et liens de fichiers partagés avec tous leurs fichiers, sans fiche. Par défaut : Désactivé. Un fichier torrent venant d’un gestionnaire de fichiers demande quand même quels fichiers, et les pages web montrent encore la fiche. |
| Ask about copied links | Adding downloads | Demande s’il faut télécharger un lien présent dans votre presse-papiers à l’ouverture de Maglev. Par défaut : Activé. Android affiche un avis quand Maglev lit le presse-papiers. |
| Parts per download | Link downloads | Définit combien de connexions un téléchargement de lien utilise. Par défaut : 8. Plus de parties peut être plus rapide ; certains serveurs refusent trop de connexions à la fois et Maglev en utilise alors une. |
| Video stream parts at once | Link downloads | Définit combien de morceaux d’un flux vidéo sont récupérés à la fois. Par défaut : 6. Plus peut être plus rapide sur une connexion rapide et consomme plus de mémoire. |
| Retry failed downloads | Link downloads | Définit l’attente avant qu’un téléchargement de lien échoué se relance seul, de 1 à 1440 minutes, ou Désactivé. Par défaut : 5 min. Seuls les téléchargements échoués à cause d’une mauvaise connexion ou d’un serveur surchargé se relancent. |
| Retry with no limit | Link downloads | Continue de relancer un téléchargement échoué au même intervalle au lieu de s’arrêter après trois essais. Par défaut : Désactivé. Affiché seulement quand Relancer les téléchargements échoués n’est pas Désactivé. |

## Advanced network

| Option | Rubrique | Remarques |
|---|---|---|
| Incoming port | Connection | Le port que Maglev écoute pour les connexions entrantes des pairs, de 1024 à 65535. Par défaut : 6881. |
| UPnP | Connection | Demande à votre routeur d’ouvrir automatiquement le port entrant. Par défaut : Activé. |
| DHT | Connection | Trouve des pairs sans tracker grâce à la table de hachage distribuée. Par défaut : Activé. |
| Local peer discovery | Connection | Trouve des pairs pour le même torrent sur votre réseau local. Par défaut : Activé. |
| SOCKS5 proxy | Proxy | Envoie le trafic des pairs et du web via un proxy SOCKS5. Par défaut : Désactivé. |
| Host | Proxy | L’adresse du proxy SOCKS5. Par défaut : 127.0.0.1. |
| Port | Proxy | Le port sur lequel le proxy SOCKS5 écoute. Par défaut : 1080. |
| Username | Proxy | Le nom d’utilisateur d’un proxy qui demande une connexion. Par défaut : Aucun. |
| Password | Proxy | Le mot de passe d’un proxy qui demande une connexion. Par défaut : Aucun. |
| Encrypt peer connections | Encryption | Choisit si les connexions aux pairs sont chiffrées quand c’est possible, toujours, ou jamais. Par défaut : Quand c’est possible. |
| Block bad addresses | IP blocklist | Bloque les pairs dont les adresses figurent dans le fichier de liste de blocage choisi. Par défaut : Désactivé. |

## Appearance

| Option | Rubrique | Remarques |
|---|---|---|
| Mode | General | Définit l’apparence de l’app : OLED, Tamisé, Clair ou Système. Par défaut : OLED. Choisissez Système pour suivre le réglage sombre ou clair de votre téléphone. |
| Accent | General | Choisit la couleur d’accent utilisée pour les boutons, les états actifs et la progression. Par défaut : Lime. |
| Font | General | Choisit le style de police de l’interface : Épuré, Rétro ou Mono. Par défaut : Épuré. Il s’applique dès que vous le choisissez. |
| Download page look | General | Choisit combien chaque téléchargement affiche sur la page de téléchargement : Compacte ou Détaillée. Par défaut : Compacte. Détaillée ajoute les quantités, les connexions et les durées. |
| Transfer name lines | General | Définit combien de lignes un long nom de transfert peut utiliser sur sa carte, ou Nom complet pour l’afficher en entier. Par défaut : 2. |
| File name lines | General | Définit combien de lignes un long nom de fichier ou de dossier peut utiliser dans la liste des fichiers d’un torrent, ou Nom complet pour l’afficher en entier. Par défaut : 2. |
| Speed totals | General | Affiche la vitesse totale de téléchargement et d’envoi au-dessus de vos transferts, avec Tout mettre en pause. Par défaut : Désactivé. |
| Tabs | General | Choisit quels onglets apparaissent dans la barre et leur ordre ; Transferts et Réglages s’affichent toujours. Par défaut : Flux RSS est masqué. L’onglet Assistant n’apparaît que quand l’assistant est activé dans les Réglages. |
| Reorder tabs | General | Ouvre une fiche où vous déplacez les onglets vers le haut ou le bas pour changer leur ordre. |
| App icon | General | Choisit l’icône de lanceur que Maglev utilise sur votre écran d’accueil. Par défaut : Teal. Android uniquement ; le changement apparaît après avoir quitté Maglev. |
| Swipe to pause or remove | General | Vous permet de balayer un téléchargement vers la droite pour le mettre en pause ou le reprendre, ou vers la gauche pour le retirer de la liste. Par défaut : Activé. Retirer un téléchargement de la liste conserve ses fichiers. |
| Vibration | General | Active ou désactive de courts bourdonnements aux appuis, au démarrage et à la fin des téléchargements. Par défaut : Activé. La vibration des notifications se règle dans les paramètres d’Android à la place. |
| Show file type icons in Transfers | General | Affiche une icône pour le type de fichier de chaque téléchargement dans Transferts. Par défaut : Activé. |

## Assistant

| Option | Rubrique | Remarques |
|---|---|---|
| Assistant | General | Ajoute l’onglet Assistant ; une fois désactivé, l’onglet est masqué et rien n’est envoyé nulle part. Par défaut : Désactivé. |
| Tokens used | General | Les jetons que l’assistant a envoyés et reçus sur ce téléphone, avec l’entrée et la sortie sur la deuxième ligne. Il n’apparaît qu’après la première utilisation. |
| Show the usage notice again | General | Rappelle l’avis d’utilisation la prochaine fois que vous ouvrez l’onglet Assistant. Il ne s’affiche qu’après avoir accepté l’avis une fois. |
| Address | Provider | L’adresse de l’ordinateur qui exécute votre propre serveur compatible OpenAI, comme Ollama. Il apparaît pour le fournisseur Personnalisé, où http est autorisé sur une adresse privée. |
| Use another provider or paste a key | Provider | Ouvre le formulaire de fournisseur pour choisir un fournisseur, coller sa clé API, choisir un modèle et le tester. La clé est conservée dans le stockage sécurisé. |

## Auto-download

| Option | Rubrique | Remarques |
|---|---|---|
| Download new items automatically | General | Vérifie vos flux en arrière-plan et ajoute les torrents correspondants. Par défaut : Désactivé. |
| Check every | General | Fréquence de la vérification en arrière-plan quand le téléchargement automatique est activé. Par défaut : 30 min. |
| Add rule | Rules | Ouvre l’éditeur de règles pour choisir quels nouveaux éléments de flux sont téléchargés et depuis quels flux. |
| Check now | Status | Lance tout de suite une vérification des flux au lieu d’attendre la suivante ; l’état au-dessus montre ce qu’elle a trouvé. |
| Open Feeds | Rules | Ouvre l’onglet Flux RSS, où vous suivez des flux ; il remplace Ajouter une règle tant que vous n’en suivez pas. |
| Skip episodes I already have | Rules | Ajoute chaque épisode une seule fois, même quand d’autres qualités apparaissent ; désactivé ajoute chaque élément correspondant. Par défaut : Activé. |
| Start paused | Rules | Les torrents ajoutés attendent jusqu’à ce que vous les repreniez. Par défaut : Désactivé. |
| Rule is on | Rules | Indique si cette règle s’exécute ; désactivée, elle reste dans la liste mais n’ajoute rien. Par défaut : Activé. |

## Backup and restore

| Option | Rubrique | Remarques |
|---|---|---|
| Export backup | General | Enregistre vos réglages, favoris, listes, torrents et téléchargements dans un fichier de sauvegarde, sans mots de passe, clés API ni jetons. Faites-le avant de changer de téléphone ou après avoir configuré les choses à votre goût. |
| Restore from backup | General | Ouvre un fichier de sauvegarde et montre ce qu’il contient pour que vous choisissiez quoi restaurer. |
| Settings | What to restore | Restaure vos réglages, préférences du navigateur, favoris et vos choix de mises à jour et de listes. Cela remplace les réglages de ce téléphone après confirmation. |
| Search sources | What to restore | Restaure vos sources de recherche et celles qui sont activées. |
| Feeds, rules and watched titles | What to restore | Restaure vos flux, leurs règles de téléchargement automatique et les titres surveillés. |
| Schedule | What to restore | Restaure vos téléchargements programmés et leurs règles. |
| Assistant | What to restore | Restaure vos préférences de l’assistant. |
| Torrents | What to restore | Ajoute à nouveau les torrents de la sauvegarde, en pause. Les fichiers ne sont pas dans la sauvegarde, donc Maglev vérifie d’abord le dossier enregistré. |
| Downloads | What to restore | Ajoute à nouveau les téléchargements de la sauvegarde, en pause. Les fichiers ne sont pas dans la sauvegarde, donc Maglev vérifie d’abord le dossier enregistré. |
| Include stats | General | Ajoute vos statistiques de téléchargement à la sauvegarde, y compris les noms de ce que vous avez téléchargé et les sites d’où cela venait. Par défaut : Désactivé. |
| Stats | What to restore | Restaure les statistiques enregistrées dans le fichier de sauvegarde. Ne s’affiche que quand le fichier contient des statistiques. |

## Browser

| Option | Rubrique | Remarques |
|---|---|---|
| Bookmarks | Your pages | Ouvre vos pages enregistrées, où vous pouvez les rechercher, les renommer ou les supprimer. |
| Import bookmarks | Your pages | Ajoute des favoris depuis un fichier HTML ou un ZIP Safari. |
| Export bookmarks | Your pages | Enregistre vos favoris dans un fichier HTML que d’autres navigateurs peuvent importer. |
| History | Your pages | Ouvre les pages que vous avez visitées, groupées par jour. |
| General | Browsing | Ouvre les réglages généraux du navigateur : moteur de recherche, taille du texte, pages, liens et onglets. |
| Start page | Browsing | Ouvre les réglages de la page de départ pour les sites souvent visités et les favoris. |
| Privacy and site data | Privacy and safety | Ouvre les réglages de navigation privée, d’historique, de cookies et d’effacement des données. |
| Ads and pop-ups | Privacy and safety | Ouvre les réglages de blocage des publicités, de listes de filtres, de sites autorisés et de fenêtres surgissantes. |
| Found files and security | More | Ouvre les interrupteurs des fichiers trouvés et de la sécurité. |

## Browser · Ads and pop-ups

| Option | Rubrique | Remarques |
|---|---|---|
| Ad blocking | Ads | Bloque les publicités et les traqueurs sur les pages que vous ouvrez. Par défaut : Activé. Désactivez-le uniquement quand un site ne fonctionne pas avec le blocage. |
| Allowed sites | Ads | Sites où le blocage est désactivé, pour que leurs publicités et traqueurs se chargent. Retirez un site ici pour le bloquer à nouveau. |
| Ask me | Pop-ups and redirects | Demande avec une fiche avant qu’une fenêtre surgissante s’ouvre ; c’est le défaut. |
| Always block | Pop-ups and redirects | Bloque les fenêtres surgissantes et les redirections sans demander. |
| Always allow | Pop-ups and redirects | Laisse les fenêtres surgissantes s’ouvrir dans un nouvel onglet sans demander. |
| Sites with their own setting | Pop-ups and redirects | Chaque site pour lequel vous avez défini des règles de fenêtres surgissantes ou de redirections rien que pour lui. |
| Filter lists | Ads | Ouvre les listes qui décident de ce qui est bloqué, avec un interrupteur pour chacune. Ouvrez-la pour activer ou désactiver une liste, ou pour les mettre à jour. |
| Blocked pop-ups | Pop-ups and redirects | Liste les fenêtres surgissantes bloquées pour chaque site, où vous pouvez les débloquer ou les autoriser à la place. |

## Browser · Allowed sites

| Option | Rubrique | Remarques |
|---|---|---|
| Search sites | General | Filtre les sites autorisés à mesure que vous tapez une partie d’adresse. |
| Blocking on this site | General | Les sites où Blocage sur ce site est désactivé, pour que leurs publicités se chargent. Désactivez-le pour un site depuis le menu ⋮ de la page, et retirez-le ici pour le bloquer à nouveau. |

## Browser · Blocked pop-ups

| Option | Rubrique | Remarques |
|---|---|---|
| Search sites | General | Filtre la liste des fenêtres surgissantes bloquées par site ou par adresse d’un lien bloqué. |

## Browser · Filter lists

| Option | Rubrique | Remarques |
|---|---|---|
| EasyList | Built in | Bloque les publicités sur la plupart des sites web. Par défaut : Activé. |
| uBlock Origin filters | Built in | Bloque plus de publicités et de fenêtres surgissantes que EasyList ne rate. Par défaut : Activé. |
| EasyPrivacy | Built in | Bloque les traqueurs qui vous suivent d’un site à l’autre. Par défaut : Activé. |
| uBlock Origin privacy | Built in | Bloque plus de traqueurs, y compris le suivi ajouté aux liens. Par défaut : Activé. |
| uBlock Origin badware | Built in | Bloque les sites connus pour des arnaques et des logiciels malveillants. Par défaut : Activé. |
| uBlock Origin unbreak | Built in | Laisse passer ce dont les sites ont besoin pour que les pages continuent de fonctionner. Par défaut : Activé. |
| uBlock Origin quick fixes | Built in | Applique des correctifs du jour pour les sites que les autres listes cassent. Par défaut : Activé. |
| Adblock Warning Removal List | Built in | Supprime les murs « désactivez votre bloqueur de publicités » que certains sites affichent. Par défaut : Activé. |
| Maglev fixes | Built in | Attrape les fenêtres surgissantes de connexion et les bandeaux « ouvrir dans l’app » que les autres listes ratent. Par défaut : Activé. |
| HaGeZi Pro: trackers and telemetry | Built in | Bloque le suivi, la télémétrie et les serveurs publicitaires que les bloqueurs DNS attrapent. Par défaut : Désactivé. Activez-la si vous voulez une couverture supplémentaire au-delà des listes intégrées. |
| StevenBlack hosts | Built in | Ajoute une grande liste d’hôtes d’adresses publicitaires et malveillantes. Par défaut : Désactivé. Activez-la si vous voulez une couverture supplémentaire au-delà des listes intégrées. |
| Malware | Malware | Le groupe Malware des listes uBlock Origin, pour les sites qui diffusent arnaques, hameçonnage et téléchargements malveillants. |
| Multipurpose | Multipurpose | Le groupe Multipurpose des listes générales d’hôtes qui bloquent les serveurs publicitaires et de suivi. |
| Annoyances | Annoyances | Le groupe Annoyances des listes qui masquent les avis de cookies, les widgets sociaux et les surcouches de fenêtres surgissantes. |
| Regions | Regions | Affiche les listes pour les langues et les pays, et combien d’entre elles sont activées. |
| Add list address | Built in | Ajoute votre propre fichier d’hôtes ou liste de filtres depuis une adresse https. Utilisez-le pour une liste qu’un site ou un ami vous donne sous forme de lien. |
| Update now | General | Télécharge la dernière version de chaque liste activée. Appuyez dessus quand une liste semble obsolète ou que le blocage rate quelque chose. |

## Browser · Found files and security

| Option | Rubrique | Remarques |
|---|---|---|
| Hide small files in Find videos | Found files | Masque les vidéos et sons de moins de 1 MB et les images de moins de 50 KB dans la liste des fichiers trouvés. Par défaut : Activé. |
| Name found files after the page | Found files | Nomme un fichier trouvé d’après la page quand le site lui donne un nom insignifiant. Par défaut : Activé. |
| Show Found button | Found files | Affiche un bouton Found sur les pages web. Maintenez et faites-le glisser pour le déplacer ; Found est toujours dans le menu ⋮ de la page aussi. Par défaut : Activé. |
| Use https when possible | Security | Essaie l’adresse https sécurisée d’une page avant celle en http simple. Par défaut : Activé. |

## Browser · General

| Option | Rubrique | Remarques |
|---|---|---|
| DuckDuckGo | Search engine | Le moteur par défaut : recherche avec DuckDuckGo quand vous tapez des mots au lieu d’une adresse. |
| Add search engine | Search engine | Ajoute votre propre moteur de recherche, jusqu’à huit, avec %s là où vont les mots recherchés. Utilisez-le pour un moteur comme SearXNG ou Kagi qui n’est pas dans la liste. |
| Google | Search engine | Recherche avec Google quand vous tapez des mots au lieu d’une adresse. |
| Bing | Search engine | Recherche avec Bing quand vous tapez des mots au lieu d’une adresse. |
| Brave | Search engine | Recherche avec Brave quand vous tapez des mots au lieu d’une adresse. |
| Open links from other apps | Links from other apps | Fait de Maglev votre navigateur par défaut pour les liens qu’ouvrent d’autres apps. Par défaut : Activé. Désactivez-le pour laisser Android utiliser un autre navigateur ou vous demander à chaque fois. |
| Desktop site by default | Pages | Demande aux sites leur version pour ordinateur par défaut. Par défaut : Désactivé. |
| Text size | Text size | Définit la taille du texte des pages, de 50 % à 200 %. Par défaut : 100 %. Augmentez-la quand le texte est difficile à lire sur de petites pages. |
| Open links in this group | Tabs | Place un lien qu’un onglet ouvre dans le groupe de cet onglet. Par défaut : Désactivé. Activez-le si vous gardez vos onglets en groupes. |
| Dark pages | Pages | Assombrit les pages qui n’ont qu’un thème clair quand Maglev est sombre. Par défaut : Activé. |

## Browser · Privacy and site data

| Option | Rubrique | Remarques |
|---|---|---|
| Clear browsing data | Cookies and site data | Efface l’historique, les cookies, les données des sites et les pages en cache, chacun avec sa propre case à cocher. Utilisez-le quand vous voulez vous déconnecter de sites ou libérer de l’espace. |
| Private browsing | History | Ne garde ni historique ni onglets ouverts et efface les cookies et pages en cache quand vous quittez le navigateur. Par défaut : Désactivé. Activez-le pour une navigation que vous ne voulez pas enregistrer. |
| Keep pop-up and ad choices from private tabs | History | Conserve les choix de fenêtres surgissantes et de publicités faits dans les onglets privés après la fin de la navigation privée. Par défaut : Désactivé. Activez-le si vous voulez que ces choix restent. |
| Save history | History | Garde les pages que vous ouvrez sur ce téléphone. Par défaut : Activé. |
| Suggest from history | History | Affiche les pages correspondantes sous la barre d’adresse à mesure que vous tapez. Par défaut : Activé. |
| Clear history when Maglev closes | History | Efface l’historique à la fermeture de Maglev et encore au démarrage suivant. Par défaut : Désactivé. |
| Clear history | History | Supprime l’historique enregistré pour une plage que vous choisissez, de la dernière heure à tout. |
| Block cookies from other sites | Cookies and site data | Refuse les cookies déposés par des sites autres que celui de la barre d’adresse. Par défaut : Activé. |
| Ask sites not to sell or share my data | Cookies and site data | Envoie le signal Global Privacy Control qui demande aux sites de ne pas vendre ni partager vos données. Par défaut : Activé. |

## Browser · Sites with their own setting

| Option | Rubrique | Remarques |
|---|---|---|
| Block automatic redirects | General | Empêche ce site de vous envoyer de lui-même vers un autre site. Par défaut : Désactivé. Activez-le pour un site qui vous redirige sans cesse quelque part. |
| Add destination | General | Ajoute une adresse vers laquelle ce site peut vous rediriger, même de lui-même. |
| Pop-ups | General | Choisit les fenêtres surgissantes de ce site : défaut du navigateur, toujours autoriser ou toujours bloquer. Par défaut : Utiliser le défaut du navigateur. |
| Add site | General | Ouvre les propres réglages d’un site après avoir saisi son adresse. Utilisez-le quand un site a besoin de ses propres règles de fenêtres surgissantes ou de redirections. |
| Search sites | General | Filtre la liste des sites à mesure que vous tapez une partie d’adresse. |

## Browser · Start page

| Option | Rubrique | Remarques |
|---|---|---|
| Show often visited sites | On a blank tab | Affiche les sites que vous ouvrez le plus, d’après votre historique, sur un onglet vide. Par défaut : Activé. |
| Show bookmarks | On a blank tab | Affiche vos favoris sous forme de tuiles sur un onglet vide. Par défaut : Activé. |

## Debrid services

| Option | Rubrique | Remarques |
|---|---|---|
| Debrid services | General | Connecte un service debrid payant qui télécharge des torrents sur ses serveurs et vous envoie les fichiers par un lien direct. Maglev fonctionne de la même façon sans. |
| Use debrid | General | Affiche un choix Direct ou Debrid quand vous ajoutez un torrent. Par défaut : Désactivé. |
| TorBox | Services | Ouvre la fiche de TorBox pour se connecter avec un code ou coller une clé API, et pour se déconnecter. Un forfait Free ne peut pas être utilisé depuis les apps, il faut donc un forfait payant. |
| AllDebrid | Services | Ouvre la fiche d’AllDebrid pour se connecter avec un PIN ou coller une clé API, et pour se déconnecter. C’est expérimental et cela demande un forfait payant. |
| Real-Debrid | Services | Ouvre la fiche de Real-Debrid pour se connecter avec un code ou coller un jeton API, et pour se déconnecter. C’est expérimental et cela demande un forfait payant. |
| Offcloud | Services | Ouvre la fiche d’Offcloud pour coller une clé API et pour se déconnecter. C’est expérimental et cela demande un forfait payant. |
| Default for new torrents | Adding torrents | Définit ce sur quoi démarre Ajouter un torrent, Direct ou un service connecté. Par défaut : Direct. |
| If the service doesn't have it | Adding torrents | Choisit ce qui se passe quand le service n’a pas de torrent en cache : demander, le récupérer là-bas ou télécharger directement. Par défaut : Demander. |
| Remove from the service after download | Adding torrents | Retire le torrent de votre compte debrid une fois les fichiers sur votre téléphone, ce qui libère de l’espace. Par défaut : Activé. |

## Languages

| Option | Rubrique | Remarques |
|---|---|---|
| Your languages | Your languages | Les langues que Maglev essaie, de la première à la dernière, avec des flèches pour les réordonner et un bouton de fermeture pour retirer chacune. Par défaut : Vide, selon votre téléphone. |
| All languages | All languages | Recherchez toutes les langues et appuyez sur une pour l’ajouter à votre liste. |

## Licenses

| Option | Rubrique | Remarques |
|---|---|---|
| Read the license | General | Ouvre le texte complet de la GNU General Public License v3.0, la licence qu’utilise Maglev, sur GitHub. |
| Built with | General | Les projets open source avec lesquels Maglev est construit, chacun avec sa licence ; appuyez sur un pour ouvrir sa page. |

## Network

| Option | Rubrique | Remarques |
|---|---|---|
| Wi-Fi only | General | Met les téléchargements en pause quand vous êtes en données mobiles. Par défaut : Désactivé. |
| Share on mobile data | General | Laisse les torrents terminés continuer d’envoyer en données mobiles ; désactivé, le partage attend le Wi-Fi. Par défaut : Désactivé. |
| Only download over a VPN | General | Met les téléchargements en pause quand aucun VPN n’est connecté. Par défaut : Désactivé. |
| Advanced | General | Ouvre les réglages réseau avancés pour le port, la recherche de pairs, le proxy, le chiffrement et la liste de blocage d’IP. |

## Notifications

| Option | Rubrique | Remarques |
|---|---|---|
| Finished-download alerts | General | Ouvre les paramètres d’Android pour les alertes de fin de téléchargement, où vous choisissez leur son et leurs bandeaux. |
| Live progress in status bar | General | Affiche la progression des téléchargements en haut de votre écran sur Android 16 et versions ultérieures. La ligne ouvre les paramètres de mise à jour en direct d’Android pour Maglev. |
| How downloads look in notifications | General | Choisit si les téléchargements partagent une notification récapitulative ou en ont une chacun, jusqu’à cinq. Par défaut : Un résumé. |
| Own notification for big downloads | General | Donne aux téléchargements de plus de 1 GB leur propre notification quand le récapitulatif est utilisé. Par défaut : Désactivé. Affiché seulement quand les téléchargements utilisent un résumé. |

## OpenSubtitles

| Option | Rubrique | Remarques |
|---|---|---|
| Use OpenSubtitles | General | Cherche dans OpenSubtitles par empreinte du fichier et par titre. Par défaut : Désactivé jusqu’à ce que vous ajoutiez une clé API. |
| Use for automatic subtitles | Today's allowance | Permet aux recherches automatiques de sous-titres pour les nouvelles vidéos d’utiliser vos téléchargements OpenSubtitles, jusqu’à votre limite quotidienne. Par défaut : Désactivé. |

## Power

| Option | Rubrique | Remarques |
|---|---|---|
| Charging only | General | Télécharge seulement quand le téléphone est branché. Par défaut : Désactivé. |
| Pause below | General | Met les téléchargements en pause quand la batterie descend sous ce niveau. Par défaut : 20 %. Réglez-le sur Désactivé pour laisser les téléchargements tourner à n’importe quel niveau de batterie. |

## Release notes

| Option | Rubrique | Remarques |
|---|---|---|
| Release notes | General | Les notes de version de la version que vous avez installée, une carte par titre. Ouvrez-les après une mise à jour pour voir ce qui a changé. |

## Scheduling

| Option | Rubrique | Remarques |
|---|---|---|
| Use a schedule | General | Active la programmation, pour que vos règles mettent en pause ou ralentissent les téléchargements à des heures définies. Par défaut : Désactivé. La ligne en dessous montre la règle active ou le moment du prochain changement. |
| Only download at night | General | Ajoute une règle qui met les téléchargements en pause de 07:00 à 01:00, pour qu’ils tournent seulement entre 01:00 et 07:00. Le bouton disparaît une fois cette règle créée. |
| Add rule | Rules | Ouvre une nouvelle règle, où vous choisissez les jours, les heures et si elle met les téléchargements en pause ou limite leur vitesse. La fiche s’ouvre sur Pause de 09:00 à 17:00 tous les jours ; modifiez ce que vous voulez avant d’enregistrer. |

## Search sources

| Option | Rubrique | Remarques |
|---|---|---|
| Show adult sources | What sources to show | Liste les sources adultes sous Désactivé pour que vous puissiez les activer ; le désactiver les éteint toutes et retire la catégorie Adulte. Par défaut : Désactivé. |
| Include adult results in All | What sources to show | Avec les sources adultes activées, mêle aussi leurs résultats à Tous ; désactivé les garde uniquement sous la pastille Adulte. Par défaut : Désactivé. |
| Warn about risky sources | What sources to show | Marque les résultats venant de sources connues pour de faux envois ou des envois dangereux. Par défaut : Activé. |
| Clear robot-check passes | What sources to show | Oublie les réussites aux contrôles anti-robot enregistrées pour chaque site, pour qu’on vous redemande. N’apparaît qu’après en avoir réussi un. |
| Wait for slow sources | How search behaves | Combien de temps Maglev attend une source lente avant de l’abandonner pour cette recherche. Par défaut : 8 s. |
| Results per source | How search behaves | Le nombre maximal de résultats pris à chaque source dans une recherche. Par défaut : 50. |
| Trusted uploaders only | How search behaves | Masque les envois Pirate Bay des membres ordinaires. Par défaut : Activé. |
| Hide dead torrents | How search behaves | Exclut les résultats que personne ne partage. Par défaut : Activé. |
| Show sources for | Show sources for | Filtre les listes Activé et Désactivé sur les sources d’un type de contenu, comme Films ou Séries. Par défaut : Tous. |
| Result name lines | Results | Combien de lignes un long nom de résultat peut utiliser dans Recherche ; Nom complet l’affiche en entier. Par défaut : 2 lignes. |
| Connect Jackett or Prowlarr | Your own indexer | Ajoute un serveur Jackett ou Prowlarr que vous faites déjà tourner comme source Torznab, pour chercher dans les trackers qu’il prend en charge, y compris les privés. |

## Settings

| Option | Rubrique | Remarques |
|---|---|---|
| Stop Maglev | General | Arrête tous les téléchargements et ferme Maglev après confirmation. Les téléchargements restent arrêtés jusqu’à ce que vous rouvriez Maglev. |

## Sites that use your account

| Option | Rubrique | Remarques |
|---|---|---|
| Add a site | General | Ajoute un site dont la connexion Maglev peut utiliser pour les téléchargements ; saisissez une adresse comme youtube.com. |
| Use a cookies file | General | Développe l’import de fichier de cookies : exportez cookies.txt sur un ordinateur, envoyez-le sur votre téléphone et importez-le ici pour les sites qui ne se connectent pas dans le navigateur de Maglev. Le fichier est conservé chiffré sur ce téléphone et jamais sauvegardé. |

## Speed and sharing

| Option | Rubrique | Remarques |
|---|---|---|
| Boost mode | Boost | Utilise le Wi-Fi et les données mobiles ensemble pour accélérer les téléchargements. Par défaut : Désactivé. Cela consomme plus de batterie et de données mobiles, et s’arrête à votre limite, en itinérance ou quand un VPN est actif. |
| Mobile data limit | Boost mode | Définit combien de données mobiles le mode Boost peut utiliser avant de s’arrêter. Par défaut : 1 GB. Choisissez entre 50 MB et 1 TB, ou désactivez la limite pour Aucune limite. |
| Count data used | Boost mode | Choisit si la limite de données mobiles compte par jour ou par mois. Par défaut : Par jour. Affiché seulement quand une limite est définie. |
| Month starts on | Boost mode | Définit le jour du mois où votre forfait se renouvelle, pour que le compteur mensuel reparte ce jour-là. Par défaut : 1. Affiché seulement quand la limite compte par mois. |
| Only while charging | Boost mode | Met le mode Boost en pause quand le téléphone n’est pas en charge. Par défaut : Désactivé. |
| Download limit | Speed | Plafonne la vitesse de téléchargement, ou la laisse sur Aucune limite. Par défaut : Aucune limite. |
| Upload limit | Speed | Plafonne la vitesse d’envoi utilisée pour le partage, ou la laisse sur Aucune limite. Par défaut : Aucune limite. |
| Connections per torrent | Speed | Définit combien de connexions aux pairs un torrent peut utiliser. Par défaut : 60. Saisissez un nombre entier de 10 à 500. |
| Active downloads | Queue | Définit combien de torrents se téléchargent à la fois ; les autres attendent dans la file. Par défaut : 3. Saisissez un nombre de 1 à 100. |
| Stop a stuck torrent after | Queue | Arrête un torrent qui ne trouve personne après cette durée et libère sa place dans la file. Par défaut : 10 min. Choisissez Jamais pour attendre sans limite de temps. |
| Sharing at once | Queue | Définit combien de torrents terminés partagent à la fois. Par défaut : 3. Saisissez un nombre de 1 à 100. |
| Stop when done | Queue | Arrête un torrent terminé au lieu de le partager. Par défaut : Désactivé. Les deux limites ci-dessous s’appliquent encore aux torrents réglés pour continuer le partage dans leurs propres options. |
| Share until I have uploaded this many times the size | Queue | Arrête le partage après avoir envoyé ce nombre de fois la taille du torrent. Par défaut : ×1.5. Illimité désactive la limite de ratio, et 1 signifie une copie complète. |
| Share for at most | Queue | Arrête le partage d’un torrent après cette durée. Par défaut : 6 heures. Illimité désactive la limite de temps. |

## Stats

| Option | Rubrique | Remarques |
|---|---|---|
| Stats | App | Ouvre Statistiques : ce que vous avez téléchargé par semaine, mois, année ou depuis toujours, dans Vue d’ensemble, Cargaison, Enregistré, Vitesse, Bloqueur et Records. |
| Forget Stats history | App | Supprime de Statistiques chaque téléchargement, jour et mois enregistré ; vos fichiers téléchargés restent. C’est irréversible. |
| Year in review | App | La carte Bilan de l’année, proposée du 1er décembre au 31 janvier, où vous choisissez ce qu’elle montre et la partagez. Il faut au moins un téléchargement terminé cette année-là. |
| Share year card | App | Partage la carte de l’année sous forme d’image via la feuille de partage d’Android, après avoir choisi ce qu’elle montre. |
| Keep stats | App | Continue de compter les nouveaux téléchargements dans Statistiques sur ce téléphone ; désactivé arrête le comptage, et ce qui est conservé reste jusqu’à ce que vous l’oubliiez. Par défaut : Activé. |

## Storage

| Option | Rubrique | Remarques |
|---|---|---|
| Download folder | General | Montre où sont enregistrés les téléchargements terminés. Par défaut : Download/Maglev. |
| Change folder | General | Ouvre le sélecteur de dossiers d’Android pour choisir un autre dossier de téléchargement. Les nouveaux téléchargements vont là ; les fichiers déjà enregistrés restent où ils sont. |
| Use default folder | General | Revient au dossier de téléchargement par défaut. Ne s’affiche que quand vous avez choisi un dossier personnalisé. |
| Sort by type | General | Place les nouveaux téléchargements dans un dossier pour leur type, comme Vidéos ou Musique. Par défaut : Activé. |
| Type folders | Type folders | Vous permet de renommer le dossier où chaque type est enregistré : Vidéos, Musique, Documents, Archives, Apps, Images et Autres. Les lignes sont désactivées tant que Trier par type est désactivé. |
| Saved folders | General | Les dossiers que vous avez choisis pour un téléchargement, gardés prêts sur la carte Enregistrer dans. En retirer un laisse ses fichiers où ils sont. Pour en choisir un à nouveau ou vider la liste. |
| Hide from gallery | General | Garde les téléchargements de Maglev hors des apps Photos et vidéos du téléphone. Par défaut : Désactivé. |

## Storage · Saved folders

| Option | Rubrique | Remarques |
|---|---|---|
| Clear all | General | Vide la liste des dossiers enregistrés après confirmation. Vos fichiers restent où ils sont. |

## Subtitle sources

| Option | Rubrique | Remarques |
|---|---|---|
| Subtitle sources | General | Chaque source de sous-titres avec son interrupteur, les langues qu’elle trouve et une note quand Maglev l’a désactivée. |

## Subtitles

| Option | Rubrique | Remarques |
|---|---|---|
| Subtitles | General | Affiche Trouver des sous-titres sur les vidéos ; désactivé grise toutes les options en dessous et arrête les recherches. Par défaut : Activé. |
| Get subtitles for new videos | General | Obtient des sous-titres pour les nouvelles vidéos dans vos langues pendant que Maglev est ouvert ; l’activer demande d’abord, car les noms de vidéos partent vers vos sources. Par défaut : Désactivé. |
| Languages | Looking for | Les langues recherchées par Maglev, dans l’ordre, sur l’écran Langues. Par défaut : Vide, selon votre téléphone. |
| Hearing impaired | Looking for | Choisit quoi faire des sous-titres qui décrivent les sons : les montrer à côté des autres, les préférer ou les éviter. Par défaut : Montrer les deux. |
| Subtitle sources | Where from | Ouvre la liste des sources de sous-titres, où chacune peut être activée ou désactivée. |
| OpenSubtitles | Where from | Ouvre OpenSubtitles, où vous ajoutez une clé API et pouvez vous connecter pour relever votre limite de téléchargements quotidienne. |
| Subtitle privacy | General | Une note indiquant qu’une recherche de sous-titres envoie le nom du fichier vidéo et une empreinte du fichier aux sources que vous utilisez, et que rien n’est envoyé avant d’appuyer sur Trouver des sous-titres. |

## Tips

| Option | Rubrique | Remarques |
|---|---|---|
| Tips | App | Ouvre le jeu Astuces : de courtes cartes pratiques par sujet, une à la fois, et il retient où vous vous êtes arrêté. |

## Updates

| Option | Rubrique | Remarques |
|---|---|---|
| App version | App | Montre la version de Maglev sur ce téléphone, avec un badge Mise à jour disponible quand une plus récente est connue. |
| Check for updates | App | Cherche maintenant une version plus récente sur GitHub et affiche le résultat sous la ligne. Utilisez-le quand vous ne voulez pas attendre la vérification quotidienne. |
| When an update is found | App | Choisit ce qui se passe quand une nouvelle version est trouvée : vous prévenir, la télécharger en Wi-Fi et demander, ou l’installer automatiquement. Par défaut : Télécharger en Wi-Fi, puis demander. |
| Check for updates another way | App | Vérifie directement la liste des versions de GitHub quand la vérification signée habituelle échoue. Utilisez-le seulement si la vérification habituelle échoue ; Maglev demande d’abord et ne retient rien de ce qu’il trouve. |
| Check automatically | App | Demande une fois par jour la dernière version à GitHub. Par défaut : Activé. |
| Update lists automatically | Lists | Met à jour une fois par jour les listes de filtres, les sources de recherche et les trackers. Par défaut : Activé. |
| Filter lists | Lists | Montre quand la liste de filtres de publicités et de traqueurs a été mise à jour pour la dernière fois, avec un bouton Vérifier maintenant. Utilisez-le si des publicités passent ou qu’une page semble cassée. |
| Search sources and trackers | Lists | Montre quand les sources de recherche et la liste des trackers ont été mises à jour pour la dernière fois, avec un bouton Vérifier maintenant. Utilisez-le si des recherches ratent des sources ou qu’un torrent ne trouve aucun pair. |
| Show new features after updates | App | Affiche une courte carte sur une nouvelle fonctionnalité après une mise à jour. Par défaut : Activé. |

## Video sites

| Option | Rubrique | Remarques |
|---|---|---|
| Update automatically | Video support | Met à jour le lecteur de sites vidéo en arrière-plan une fois par jour en Wi-Fi. Par défaut : Activé. Certains sites cessent de fonctionner quand le lecteur est ancien. |
| Update on mobile data | Video support | Laisse la mise à jour quotidienne du lecteur utiliser les données mobiles en plus du Wi-Fi. Par défaut : Désactivé. Laissez-le désactivé pour garder les mises à jour en Wi-Fi. |
| Video reader | Video support | Montre la version du lecteur et sa dernière vérification, avec Vérifier maintenant pour le mettre à jour. La ligne en dessous indique pourquoi la dernière vérification n’a pas mis à jour. |
| When you share a link | General | Choisit ce que fait le partage d’un lien vidéo : afficher la fiche ou télécharger tout de suite. Par défaut : Afficher la fiche. Avec Demander à chaque fois pour la qualité vidéo, les liens vidéo ouvrent encore la fiche. |
| Save as | General | Choisit si les liens vidéo s’enregistrent comme Vidéo ou Audio. Par défaut : Vidéo. Les liens de sites musicaux commencent toujours sur Audio. |
| Audio quality | General | Définit le débit audio maximal que Maglev prend ; Best et Smallest sont aux extrémités. Par défaut : Best. |
| Audio format | General | Définit comment les enregistrements audio sont écrits : Meilleure qualité, Original, Opus, M4A ou MP3. Par défaut : Meilleure qualité. |
| MP3 bitrate | General | Définit le débit des enregistrements MP3, ou Variable pour s’adapter au son. Par défaut : Variable. Affiché seulement quand le format audio est MP3. |
| Lyrics | General | Enregistre les paroles des chansons à côté du fichier audio et à l’intérieur quand elles peuvent être trouvées. Par défaut : Activé. Quand le site n’en a pas, le nom de la chanson, l’artiste, l’album et la durée partent vers LRCLIB, jamais pour les vidéos privées. |
| Video quality | General | Définit la plus grande hauteur vidéo que Maglev prend, ou Demander à chaque fois. Par défaut : 1080p. Maglev prend cette hauteur ou la plus proche en dessous ; les versions HDR ne sont jamais choisies pour vous. |
| Sound language | General | Choisit la piste sonore pour les vidéos qui en ont plusieurs : Original ou la langue de votre téléphone. Par défaut : Original. S’il n’y a pas de piste dans votre langue, vous obtenez l’original. |
| Save extras in the video | General | Place le titre, la chaîne, la date, la couverture, les chapitres et les sous-titres choisis à l’intérieur des vidéos enregistrées. Par défaut : Activé. Les sous-titres sont aussi enregistrés dans leur propre fichier. |
| Playlists get their own folder | General | Enregistre une playlist ou un album dans un dossier à son nom. Par défaut : Activé. |
| Number files in playlist order | General | Commence chaque fichier par sa place dans la playlist, comme 01 - Title. Par défaut : Activé. |
| Sites that use your account | General | Ouvre les sites auxquels vous vous êtes connecté, pour que Maglev puisse utiliser votre compte pour les vidéos qui en ont besoin. |
| Video sites | General | Les valeurs par défaut pour les liens des sites vidéo et musicaux, du partage et de la qualité aux playlists et au lecteur. |

## Watches

| Option | Rubrique | Remarques |
|---|---|---|
| Download from risky sources | General | Laisse la notification d’une surveillance proposer Télécharger pour une nouvelle copie que seules des sources risquées listent. Désactivé ouvre Recherche à la place, où la copie porte son avertissement, et l’interrupteur reste désactivé tant que Avertir pour les sources risquées n’est pas activé. |
| Use mobile data | General | Laisse cette surveillance vérifier en données mobiles ; désactivé signifie Wi-Fi uniquement. Par défaut : Désactivé. |
| Check every | General | Fréquence de vérification de cette surveillance pour de nouvelles copies du titre. Par défaut : 6 heures. |
| Watches | General | Vos surveillances, chacune avec ses filtres, sa dernière vérification et sa dernière nouvelle copie, plus Pause et Supprimer. Cherchez un titre et appuyez sur Surveiller pour en ajouter une. |
