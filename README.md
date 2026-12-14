# MyTEC · Métro de Charleroi

Sur ton téléphone ou ton Mac, ouvre [MyTEC](https://mytec.nxtaigen.com/) sans compte. Le site et les données de transport sont publics. L’APK Android reste distribué via le dépôt GitHub privé. Une version locale est également disponible sur le Mac.

## Démarrer sur le Mac

Sur ce Mac, double-clique sur **MyTEC.command** dans le Finder. Le lanceur ouvre Chrome et réutilise le serveur s’il tourne déjà. Garde sa fenêtre Terminal ouverte. Utilise **Ctrl + C** dans cette fenêtre pour arrêter le serveur.

Depuis une nouvelle copie du projet, installe [Bun](https://bun.sh/) et assure-toi que la commande `unzip` est disponible. Dans le dossier du projet, exécute les commandes suivantes.

```sh
bun install --frozen-lockfile
bun start
```

Sur macOS, l’installation prépare le lanceur local à partir de `MyTEC.command.in`. La commande `bun run launcher` permet de le recréer.

Par défaut, le serveur lancé sur le Mac écoute uniquement sur `127.0.0.1`. Le site hébergé fonctionne même quand le Mac est éteint. Internet reste nécessaire pour le fond de carte, le direct, la recherche d’adresses et les chemins hors de la zone de marche locale.

## Hébergement sur le VPS

Le service Docker Compose `mytec` du projet `perso`, environnement `production`, tourne sur le VPS principal de Dokploy. Il utilise le dépôt privé et la branche `main`. Le déploiement est manuel depuis Dokploy. La construction exécute `bun run check`. Le conteneur démarre sans privilèges et conserve les derniers horaires sur le volume `mytec-data`.

- **Réseau.** L’enregistrement DNS `A` de `mytec.nxtaigen.com` pointe vers le VPS avec le proxy Cloudflare et TLS strict. Aucun tunnel n’est nécessaire. Traefik gère le certificat Let’s Encrypt dans Dokploy et transmet les requêtes HTTPS à `mytec` sur son port interne `4173`. Le conteneur ne publie aucun port sur le VPS.
- L’accès à la carte, aux horaires et aux itinéraires est ouvert, y compris dans l’application Android. Le serveur vérifie le domaine, refuse les appels intersites du navigateur et limite les recherches, les calculs à pied et les demandes de notifications. Sa sonde `GET /_health` fonctionne uniquement depuis la boucle locale du conteneur.
- Dans les variables privées de Dokploy, définir `MYTEC_HOST` (nom de domaine sans protocole) et `BMC_API_KEY` (clé Standard). L’image active `MYTEC_MODE=public`. La clé reste hors de l’image, du code client et du dépôt.
- Les favoris et les réglages sont propres à chaque installation. Ils restent sur l’appareil.
- Pour le plan d’accès, configurer `APPLE_MAPS_TEAM_ID`, `APPLE_MAPS_KEY_ID` et le corps Base64 de la clé Plans au format PKCS8 dans `APPLE_MAPS_KEY_BASE64` sur Dokploy. En local, définir plutôt `APPLE_MAPS_KEY_FILE` avec le chemin absolu du fichier privé `.p8` hors du projet. Sans clé, les horaires et la carte principale restent utilisables.

## Installer MyTEC sur Android

### Application Android native

1. Connecte-toi au compte GitHub qui a accès au dépôt privé. Ouvre la [dernière version Android](https://github.com/The0px/mytec/releases/latest), télécharge le fichier `MyTEC-…apk` dans les pièces jointes et ouvre-le. Si Android demande une autorisation d’installation, accorde-la au navigateur utilisé pour ce téléchargement. Tu peux la retirer ensuite.
2. La carte et les panneaux sont identiques à ceux du site mobile. Ouvre **Mon trajet** et choisis par exemple **M2 · Waterloo → Fontaine**. Les horaires enregistrés, les vues 3D et les annonces intégrées sont fournis avec l’APK. Le fond de carte, le direct et les itinéraires par adresse demandent Internet.
3. Choisis **Démarrer la marche**, **Je suis à bord** ou **Suivre à bord** pendant que l’application est visible. Autorise la position précise pendant l’utilisation, la détection d’activité et les notifications. Tu peux ensuite verrouiller l’écran. Dans **Paramètres → À bord**, vérifie les alertes, le guide vocal et l’état des notifications en direct. Évite de lancer simultanément les alertes web du même trajet.
4. Si MyTEC ne repère pas la montée, touche **Je suis à bord**. Utilise **Indiquer ma station** pour recaler le suivi ou **Changer de départ** si tu as raté la rame. Les estimations en tunnel peuvent dériver. Vérifie les annonces de la rame avant de descendre.

Android 16 décide de la mise en avant des [notifications en direct](https://developer.android.com/develop/ui/views/notifications/live-update). Sur Galaxy, vérifie aussi [Now Bar → Contenu dynamique](https://www.samsung.com/fr/support/mobile-devices/how-to-use-the-now-bar-on-the-lock-screen-of-your-samsung-galaxy-device/). La notification classique reste utilisée lorsque la mise en avant est indisponible. Android peut restreindre le suivi si tu forces l’arrêt ou si la batterie est très limitée.

**Mises à jour** · MyTEC vérifie le numéro de la dernière version publiée, sans compte. Tu peux le vérifier manuellement dans **Paramètres → Trajets → MyTEC Android**. Seul le téléchargement de l’APK sur GitHub demande d’être connecté. Installe la nouvelle version sans désinstaller l’ancienne. La publication privée et la signature sont décrites dans le [guide Android](android/README.md).

### Application web installable dans Chrome

1. Ouvre [MyTEC](https://mytec.nxtaigen.com/) dans Chrome. Dans **Paramètres → Trajets**, touche **Installer MyTEC** puis **Installer**. Si Chrome ne propose pas encore le bouton, utilise le [menu d’installation de Chrome](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=fr). Lance ensuite MyTEC depuis son icône.
2. Dans **Paramètres → À bord**, active **Notifications**, autorise-les dans Android et vérifie que **Écran verrouillé** est activé. Choisis **Chaque arrêt** ou **Avant et à l’arrivée**. Pour laisser le téléphone se verrouiller automatiquement, désactive **Garder l’écran allumé**.
3. Touche **Tester écran verrouillé** et verrouille l’écran. Un essai est prévu environ 15 secondes plus tard, sans course active. Rouvre MyTEC et valide avec **Enregistrer**. Si tu ne reçois rien, vérifie les [notifications Android](https://support.google.com/android/answer/9079661?hl=fr) de MyTEC et Chrome, l’affichage sur l’écran verrouillé et ta connexion.
4. Quand tu montes dans le tram, vérifie le sens, la course et ta station de descente. Touche **Suivre à bord** et attends **Alertes actives · écran verrouillé inclus**. Les alertes commencent au premier arrêt après le départ. Elles s’arrêtent à destination, avec **Terminer le suivi**, ou quand tu quittes volontairement le suivi. En cas de fermeture du navigateur, tu peux reprendre la course depuis l’accueil ou y arrêter les alertes avec la croix.

Dans la version web, le direct et les alertes à distance nécessitent Internet. Une perte de connexion peut retarder ou empêcher une alerte. Un suivi web déjà enregistré sur le VPS continue sans onglet ouvert.

## Sur téléphone

- **Itinéraire** ouvre le formulaire en plein écran. Pour arriver à une heure précise, choisis **Arriver avant**, puis **Aujourd’hui**, **Demain** ou **Autre date**. Le calcul inclut la marche jusqu’à destination.
- **Horaires** affiche les départs de la station sélectionnée. Touche son nom pour changer de station, puis **Filtres** pour choisir la ligne, le jour ou le sens. La flèche de retour te ramène au même endroit dans la liste.
- Pince la carte avec deux doigts pour zoomer, y compris depuis un nom de station ou une rame. Dans l’application Android et la version web installée, les panneaux et les boutons restent fixes pendant le zoom. Dans un onglet du navigateur, tu peux encore agrandir le texte des panneaux.
- **Carte** affiche le tracé. Touche le résumé en bas pour retrouver les détails. Déplie une étape à pied et choisis **Voir le chemin sur la carte** pour cadrer cette portion seule.
- **Arrêts et suivi** ouvre la liste des stations et les options du trajet. Dans l’aperçu, touche un arrêt pour voir la rame à cet endroit. En direct, la carte indique la source de la position et l’arrêt actuel ou le prochain arrêt.
- Fais glisser la poignée vers le bas pour agrandir la carte depuis l’accueil, ou vers le haut pour préparer un trajet. Le bouton des calques au-dessus de la localisation regroupe le recentrage, la vue 2D ou 3D et la vue du réseau.

## Utilisation

- **Personnaliser MyTEC.** Ouvre **Paramètres** avec la roue dentée près de l’étoile. Dans **Trajets**, choisis ta ligne et ta station d’accueil, ton allure de marche et ta marge avant le métro. La station d’accueil règle la carte et les prochains départs. Tu peux toujours choisir une autre station pour un trajet. Valide avec **Enregistrer**. Pour revenir aux valeurs d’origine sans effacer tes favoris, choisis **Réinitialiser** puis **Enregistrer**.
- **Utiliser le calendrier.** Choisis un jour dans la grille ou utilise **Aujourd’hui** ou **Demain**. Au clavier, les flèches changent de jour ou de semaine. Les touches de page changent de mois. Saisis l’heure et les minutes au clavier, colle une heure comme `8 h 30` ou utilise les flèches. **Échap** ferme la fenêtre sans appliquer les changements.
- **Préparer le départ.** Saisis une adresse en Belgique, un lieu ou une station. Tu peux aussi choisir un point sur la carte ou autoriser ta localisation. Clique sur **M2** pour imposer cette ligne. Avec une adresse de départ seule, **Trouver ma station** compare les accès à pied. Avec une arrivée, **Calculer l’itinéraire** inclut la marche, le métro et la marche finale. En mode **Toutes**, une correspondance est possible.
- **Choisir l’heure d’arrivée.** Renseigne ton point de départ et ta destination. Clique sur **Arriver avant**, choisis le jour et l’heure de Bruxelles, puis **Valider l’arrivée** et **Calculer l’itinéraire**. MyTEC propose le dernier départ encore possible pour arriver le jour choisi, au plus tard à cette heure, marche finale comprise. L’avance estimée est indiquée pour chaque proposition. Si aucun trajet ne convient, tu peux modifier l’heure sans ressaisir les adresses. **Départ** permet de revenir à une recherche à partir d’une heure donnée.
- **Choisir la station de départ.** Pour une adresse, choisis la station de montée dans la liste si tu préfères un autre arrêt. L’application utilise les temps de marche calculés sur les rues. L’allure **Tranquille** ajoute 25 % au temps de marche et l’allure **Rapide** le réduit de 15 %, avant arrondi à la minute supérieure. La marge par défaut est d’une minute, réglable de zéro à cinq minutes. **Démarrer la marche** revient à l’heure actuelle et actualise les indications avec la position de l’appareil.
- **Consulter les horaires.** Choisis une station sur la carte ou dans le panneau. **Tous les horaires** donne accès aux deux sens, aux jours publiés et aux passages déjà partis. Les étoiles enregistrent des stations favorites. La cloche affiche les perturbations par ligne et les suppressions annoncées.
- **Explorer la carte.** Clique sur une rame pour voir sa course et choisir où descendre. Les badges avec un point désignent les rames suivies par LETEC. Entre deux relevés, le dessin avance selon la vitesse publiée, au maximum de 300 m, sans dépasser le prochain arrêt. Le suivi des stations utilise les mesures d’origine. Un relevé de plus de 70 secondes est écarté. Si la même position sans cap ni vitesse revient pendant au moins 45 secondes entre deux quais et que l’heure corrigée du prochain passage est dépassée de 15 secondes, MyTEC revient aux horaires et retire le point du badge. Les autres rames sont positionnées par interpolation sur les tracés, avec les corrections horaires disponibles. Les deux caisses pivotent autour du soufflet. Les bogies s’orientent selon la courbure de la voie. Le bouton 2D/3D mémorise la vue choisie. La boussole recentre la carte. Dans **Paramètres → Carte**, tu peux masquer les noms des stations secondaires et désactiver l’aperçu automatique hors service. **Réduire les animations** s’applique aux fenêtres, aux panneaux, à la carte et aux transitions des rames. MyTEC respecte aussi la préférence de ton système.
- **Revenir au direct.** Le sélecteur d’heure utilise l’heure de Bruxelles. Hors service, un aperçu du prochain matin est proposé. **En direct** revient au présent. Les positions en aperçu proviennent des horaires. Le bouton de lecture anime l’aperçu.

### Navigation à pied

Dans **Itinéraire**, choisis deux points puis **Tout à pied** pour préparer le chemin direct. Pour un trajet avec métro, chaque tronçon à pied propose **Aperçu à pied en 3D**, avant le départ et après la descente. L’aperçu fonctionne sans GPS. Lance la lecture, déplace le curseur, passe au virage suivant ou change la vitesse entre ×1, ×3 et ×8. Avec une heure d’arrivée imposée, le trajet direct affiche aussi l’heure à laquelle partir.

- **Guidage GPS** ou **Démarrer la marche** suit ta progression sur le chemin. Le panneau indique la prochaine manœuvre et sa distance. En bas, tu retrouves le temps restant, la distance et l’heure d’arrivée estimée. Le haut-parleur active les indications vocales en français si ton navigateur dispose de la synthèse vocale.
- Fais glisser la vue pour regarder autour de toi puis touche **Recentrer**. Au clavier, utilise les flèches puis Entrée. Touche la petite carte pour ouvrir le plan incliné dans le sens de la marche. La commande d’agrandissement montre le parcours entier, nord en haut. Le bouton de vue à la première personne te ramène dans la rue. En cas d’indisponibilité de la 3D, le guidage continue sur le plan.
- En chemin vers la station, **Mon trajet** conserve le suivi pour mettre à jour les départs accessibles. À proximité de la station, **Départs** ouvre les horaires du trajet. La croix ou le geste Retour depuis le guidage arrête la localisation à pied.
- **Boussole à pied** s’active automatiquement en guidage GPS sur un téléphone compatible. Si le navigateur le demande, touche **Autoriser la boussole**. À plat, pointe le haut de l’écran vers la rue. Téléphone relevé, vise la rue avec le dos du téléphone. La vue 3D et le petit plan tournent même à l’arrêt. Le plan d’ensemble garde le nord en haut.
- La flèche sous la consigne indique où se trouve le tracé bleu par rapport au téléphone. Tourne jusqu’à lire **Chemin devant toi**. À l’arrivée à Waterloo ou à Palais, elle peut indiquer l’entrée depuis la fin du tracé. Le cap peut être perturbé près du métal et la position GPS reste approximative. Vérifie la signalisation sur place.
- L’icône de boussole permet de l’essayer en aperçu sans GPS ou de la couper pour cette marche. Désactive **Paramètres → Trajets → Boussole à pied** pour conserver la vue orientée sur le chemin au démarrage. Si le cap manque ou si l’accès est refusé, la caméra reprend le sens du trajet.
- Garde MyTEC au premier plan. Si le signal GPS devient trop imprécis ou trop ancien, les consignes se mettent en pause. Quand une position fiable s’écarte du chemin, MyTEC peut le recalculer vers le même point.
- La vue est une reconstitution. Les bâtiments détaillés se concentrent dans le centre de Charleroi et le long des lignes. Les chemins de Waterloo et de Palais visent les accès cartographiés en surface. Le calcul privilégie les voies piétonnes et les traversées cartographiées. Lorsqu’un trottoir longe une rue, MyTEC estime son emplacement à partir des informations de côté dans OpenStreetMap et des bordures relevées en Wallonie. Le guidage, sa durée, la voix et le tracé utilisent le même chemin. Un tronçon sans données suffisantes peut suivre l’axe de la rue. Les travaux et les traversées ne sont pas tous représentés. Utilise les trottoirs et les passages autorisés sur place.

### Arrêts et fluidité

- Si le TEC donne une seule heure de passage, l’animation freine puis marque environ 12 secondes à quai avant de repartir. Cette pause est raccourcie sur les tronçons très courts. Les durées d’arrêt publiées sont prioritaires. Les arrêts indiqués comme non desservis sont traversés sans pause.
- En direct, le dessin s’arrête au quai encore devant lui, même si le TEC annonce déjà la station suivante. Si deux relevés consécutifs encadrent un seul quai proche, la carte et la cabine peuvent reconstituer brièvement l’arrêt. Cette reconstitution ne modifie ni les heures de passage ni les notifications.
- Les rames, la vue cabine et le guidage à pied visent **60 images par seconde** pendant le mouvement. La carte regroupe les modèles 3D visibles sur un calque séparé et réutilise le fond de ville. À pied, la boussole fait pivoter un plan des rues gardé en mémoire. Le tracé, les indications et les boutons restent au-dessus. Si l’appareil peine à suivre, MyTEC réduit progressivement la résolution de la 3D en préservant la netteté des textes et de la carte. La cadence réelle dépend de l’écran et des performances de l’appareil.
- Le suivi recentre la carte lorsque la rame quitte la zone centrale. Quand toutes les rames visibles sont immobiles, la 3D se met en pause une fois le décor chargé. Un onglet masqué ou une boîte de dialogue ouverte suspend aussi le rendu. Les alertes déjà activées sur le serveur continuent.

### Retrouver la station et ses accès en 3D

Choisis une ligne puis ouvre **Options de la carte → Stations 3D**. Sur ordinateur, utilise le bouton en forme de bâtiments. Les flèches suivent les arrêts d’une même course dans l’ordre du TEC. Touche le nom de la station pour ouvrir ses horaires. La croix ou la touche Échap rétablit le cadrage précédent.

Sur le **M2**, ouvre **Waterloo** puis avance vers **Palais**. Les pictogrammes bleus indiquent les entrées piétonnes documentées. Ailleurs, le symbole de tram désigne le point d’arrêt TEC. Pour voir les quais en sous-sol, utilise la cabine.

Depuis la fiche d’une station, **Plan d’accès** ouvre Apple Plans. Touche l’entrée souhaitée pour situer sa rue sur la carte. Les numéros servent à repérer les points sur ce plan. Le tableau affiche jusqu’à quatre passages sur la ligne choisie et conserve les suppressions connues. Il reste accessible en cas de panne d’Apple.

La carte et la cabine partagent les mêmes contours d’immeubles, volumes, toits, repères et arbres. La vue aérienne conserve les profils de toit et les ombres des volumes proches. Ses teintes claires laissent les lignes du tram bien visibles. Dans la cabine, les fenêtres, les enseignes, les vitrines et les matériaux se précisent à l’approche du tram. Les deux vues utilisent des modèles 3D sans photographies de façade ni fond satellite.

### Voir le trajet depuis la cabine

- Touche une rame sur la carte et choisis **Vue cabine**. Tu suis cette rame sans autoriser la localisation ni démarrer de notifications. Pour passer au suivi personnel, ouvre **Arrêts et suivi** puis **Suivre à bord**.
- Pour essayer un trajet à l’avance, ouvre une course future dans **Horaires** et choisis **Aperçu en cabine**. Le bouton de vitesse alterne entre ×1, ×4 et ×10. Utilise le curseur, la pause ou les noms d’arrêt. Avec la réduction des animations, lance la lecture manuellement.
- Pendant un suivi ou un aperçu, **Carte** et **Cabine** changent la vue sans quitter la course. Le bouton d’agrandissement masque le panneau et la même commande le rétablit. La carte passe en mode souterrain sur les tronçons en tunnel. Tu peux conserver la carte claire dans **Paramètres → Carte → Mode souterrain**.
- Fais glisser la vue pour regarder sur les côtés ou touche le **fauteuil** pour te retourner vers les sièges. Le pupitre et l’écran au-dessus de l’allée indiquent la même station. Quand tu regardes sur le côté, un encart rappelle la ligne, l’arrêt et la distance restante. Le rendu de la cabine et celui des quais utilisent des plans de profondeur séparés pour que le décor ne traverse pas le pupitre. Touche **Regarder devant** ou double-clique dans la cabine pour revenir au pare-brise. Au clavier, place le focus sur la scène, utilise les flèches, **Fin** pour te retourner et **Entrée** pour regarder devant.
- Pour comparer les deux stations, choisis **Horaires → Waterloo → M2 vers Anderlues → Aperçu en cabine**. Mets en pause à Waterloo, puis avance jusqu’à **Palais**. Dans l’autre sens, pars de Palais vers **Gare Centrale** pour voir l’ascenseur et l’autre mur de Waterloo.
- À Waterloo et à Palais, les écrans de quai affichent jusqu’à deux départs par sens dans les 90 prochaines minutes. Ils suivent l’heure de la course, y compris quand tu déplaces le curseur en **Aperçu**. Les départs annulés, les arrêts supprimés et les passages sans embarquement sont exclus selon les données disponibles dans MyTEC. La scène ne fait aucun appel supplémentaire au TEC.
- À essayer sur le M2, les colonnes lumineuses de **Palais**, la verrière de **Piges**, le château d’eau et les halles de **Providence**, les côtés ouverts de **Leernes** et les panneaux rouges de **Fontaine**. Tu peux regarder autour de toi même en pause.
- Si le navigateur interrompt la 3D, MyTEC garde la course et l’angle de vue tant que la page reste ouverte. Au retour du contexte graphique, la carte recharge les rames et les repères et la cabine redessine le rétroviseur. Pendant la récupération de la cabine, tu peux choisir **Revenir à la carte**.
- La cabine suit la voie et les quais cartographiés dans le sens de ta course. Les points des horaires peuvent être décalés du milieu des quais. MyTEC raccorde chaque arrêt à son quai pour la scène, en conservant les horaires, les positions mesurées et les notifications du suivi. Le long d’une portion sans correspondance fiable, la cabine reprend le tracé du trajet. Les mentions **Aperçu**, **GPS**, **Tram TEC**, **Capteurs · estimé** ou **Estimation** indiquent la source du déplacement. La cabine peut fonctionner avec un décor partiel en cas de perte de connexion.

### Essayer Waterloo → Fontaine

1. Choisis les **stations** Waterloo et Fontaine puis la ligne **M2**.
2. Choisis un matin couvert par le calendrier et lance le calcul. Pour l’extrait inclus, le dimanche 13 décembre 2026 à 08 h 15 donne un départ de Waterloo à 08 h 36 et une arrivée prévue à Fontaine à 08 h 55, sous réserve de modification par le TEC.
3. Essaie **Arrivée** pour le même jour à 09 h 00. Le dernier M2 compatible part à 08 h 36 et laisse cinq minutes d’avance. Pour une arrivée à 08 h 54, il faut prendre le M2 de 08 h 06. Les horaires restent des prévisions. Rétablis 09 h 00 pour la suite.
4. Ouvre **Aperçu du suivi à bord**, puis clique sur **Virage suivant**. Pour le départ indiqué, le premier virage est à 08 h 36 min 16 s et le second à 08 h 36 min 54 s. Utilise la lecture ou les flèches du clavier sur le curseur pour observer le passage du tram seconde par seconde. Une fois le dernier virage passé, **Premier virage** revient au début de la sélection.
5. Sur téléphone, ouvre **Arrêts et suivi**. Choisis **Leernes**. Le panneau indique Paradis comme prochain arrêt, puis invite à se préparer à descendre à Fontaine. La lecture accélérée et le curseur permettent de vérifier chaque étape sans autoriser la localisation.

### Écouter le guide avant de partir

1. Dans **Mon itinéraire**, touche **Essai vocal du M2** sous la portion de métro. Pour une correspondance, tu peux essayer chaque ligne séparément. Depuis **Horaires** ou la carte, choisis une rame, sélectionne ta station de descente et touche **Essai vocal**.
2. L’aperçu avance à vitesse ×10. La voix garde un débit normal. Touche **Pause**, puis **Leernes** pour entendre « Leernes. Prochain arrêt, Paradis. » Avec **Arrêt suivant**, le guide te rappelle de te préparer à descendre à Fontaine. **Réécouter** répète la phrase. Le haut-parleur coupe ou réactive la voix. Depuis la carte, **Arrêts et suivi** retrouve les commandes.
3. **Fermer l’aperçu** coupe la lecture et revient à la sélection. Cet essai ne demande ni localisation, ni accès aux capteurs, ni micro et n’envoie aucune notification. Il ne modifie pas les préférences du direct.

Pour un essai court, touche **Paramètres → À bord → Tester la voix**. Pour le vrai trajet, active **Annonces vocales**, choisis **Chaque arrêt** ou **Avant et à l’arrivée**, puis **Enregistrer**. Vérifie le volume multimédia. Les annonces vocales nécessitent que MyTEC reste au premier plan.

### Suivre un vrai trajet

À l’heure du départ, en mode **Direct**, ouvre la course puis **Suivre à bord** ou **Je suis à bord**. Pour un départ récent depuis une station, **Déjà à bord ?** permet aussi de retrouver la rame pendant les huit premières minutes si elle dessert encore la destination. Plus de dix minutes avant le départ, l’application propose un aperçu.

Si tu as fixé une heure d’arrivée, le suivi à bord rappelle cette limite et estime ton avance ou ton retard à destination, en incluant la marche après le métro. Une correspondance trop courte ou supprimée rend la prévision incertaine.

La position de l’appareil est prioritaire à l’écran. Si elle est trop ancienne ou trop imprécise, MyTEC peut utiliser une position cohérente de la même course TEC. Le panneau précise la source. Une fois la station de descente confirmée par le GPS ou la rame, le suivi GPS s’arrête. Si le trajet prévoit une correspondance ou un dernier tronçon à pied, tu peux le consulter à l’arrivée.

**Localisation hybride** est activée par défaut dans **Paramètres → À bord**. Sur un trajet réel, autorise la localisation précise et touche **Autoriser les capteurs** si le bouton apparaît. Sous **Arrêts et suivi**, l’option indique si le téléphone reçoit des mesures et permet de suspendre l’analyse pour ce trajet. Si tu montes déjà en tunnel sans position exploitable, attends que les capteurs répondent, puis touche **Indiquer ma station → Waterloo** à quai. Tu peux te recaler à une autre station desservie avant la destination.

Quand le GPS ou la position de la rame manquent, **Capteurs · estimé** indique une progression probable depuis le dernier repère. MyTEC combine les mouvements du téléphone, la dernière vitesse plausible, les temps de parcours et le tracé des rails. Le gyroscope aide à écarter les gestes brusques. L’estimation reste avant le prochain quai jusqu’à une pause détectée à proximité ou un nouveau relevé. Elle expire après trois minutes sans repère. Un déplacement du téléphone, des voies très lisses ou un arrêt dans le tunnel peuvent fausser le résultat. Cette estimation seule ne confirme jamais ta descente et ne déclenche aucune alerte locale. Vérifie le nom de la station à bord.

Si les capteurs sont absents, refusés ou suspendus, le suivi s’appuie sur les sources disponibles. MyTEC ne scanne pas les appareils Bluetooth et ne tente pas de déduire une position de la couverture 5G.

L’option **Écran verrouillé** confie les alertes au serveur via [Web Push](https://developer.mozilla.org/en-US/docs/Web/API/Push_API). Il suit la course LETEC, puis utilise les horaires corrigés et le dernier retard connu si la rame cesse d’émettre. Dans ce cas, le message précise **Estimé** ou **Arrivée estimée**. Un arrêt manqué peut être annoncé comme dépassé. La voix, les capteurs et le GPS dépendent de la page visible. Sans l’option à distance, seules les positions GPS ou TEC confirmées déclenchent des alertes locales. En tunnel ou en l’absence de réseau, vérifie les indications à bord.

## Accès aux données

MyTEC utilise les [quatre flux GTFS de LETEC](https://data.belgianmobility.io/fr/data.html?agency=tec). Les horaires, les parcours et les quais proviennent de l’archive. Les positions, les changements par course et les alertes proviennent des trois flux temps réel. Le numéro de l’arrêt cible sert à départager des voies presque superposées uniquement si son identifiant de quai concorde. MyTEC écarte les indicateurs de remplissage sans mesure exploitable et évite de doubler ces requêtes avec les flux SIRI dérivés.

Les [rotations prévues](https://gtfs.org/documentation/schedule/reference/#tripstxt) regroupent des courses théoriques par véhicule et jour de service. Elles ne suffisent pas à confirmer l’identité de la rame en direct. L’accessibilité d’une rame et celle de son quai sont deux données distinctes. Le champ vélo et la plupart des numéros de quai sont vides dans l’extrait tram de décembre 2026. MyTEC ne déduit aucune garantie d’accès de ces champs.

Sur le Mac, la clé personnelle se trouve dans `.env.local` à la racine du projet. Sur le VPS, elle provient de la configuration privée de Dokploy. Seul le serveur l’envoie à Belgian Mobility. Sur ce Mac, elle est déjà configurée. Sur une nouvelle installation, crée un abonnement Standard depuis le [portail développeur Belgian Mobility](https://api-management-opendata-production.developer.azure-api.net/) puis copie `.env.example` vers `.env.local` et renseigne `BMC_API_KEY` dans un éditeur. Utilise `chmod 600 .env.local` et redémarre le serveur. Ne partage jamais ce fichier.

Avec l’accès Standard, tant que MyTEC est visible ou qu’un suivi à distance est actif, le serveur vérifie les **positions toutes les 5 secondes environ**, les changements d’horaires toutes les 30 secondes et les perturbations toutes les 90 secondes. Les onglets et le suivi écran verrouillé partagent les mêmes requêtes sur chaque serveur. Une réponse inchangée conserve l’heure du dernier relevé TEC. Une rame sans signal exploitable reste estimée. **Sources et confidentialité** indique l’heure de publication de chaque flux, le rythme prévu et le compteur de l’installation consultée.

Les [conditions de Belgian Mobility](https://data.belgianmobility.io/fr/terms.html) indiquent 12 000 appels par jour et 500 par minute pour la clé Standard. MyTEC réserve une marge en répartissant les appels sur 24 heures glissantes entre le VPS (8 500, 60 par minute) et le Mac (2 500, 30 par minute). Pendant les premières 24 heures d’un nouveau compteur, les plafonds sont de 6 000 et 1 750 pour tenir compte des appels antérieurs. Si le budget baisse, les positions passent à 15 secondes, puis 40 secondes sur le VPS ou 120 secondes sur le Mac. Le rythme s’accélère à nouveau lorsque les anciens appels sortent de la fenêtre. Quatre appels restent réservés aux horaires statiques sur chaque installation.

Le fichier privé `.cache/tec.sqlite` garde les heures des tentatives et les pauses imposées par le fournisseur. Les erreurs, les réponses HTTP 304 et les imports manuels depuis le TEC comptent aussi. Conserve ce fichier lors des redémarrages et déploiements. Les compteurs locaux ne voient pas les autres applications utilisant la même clé. Pour ajouter une installation indépendante, répartis les plafonds dans `server/quota.ts`. Le mode anonyme, disponible sans clé, garde son rythme limité et son propre compteur.

Le serveur vérifie périodiquement la version de l’archive GTFS et conserve le dernier extrait valide dans `.cache/`. Le fichier initial `data/metro.json.gz` contient uniquement les métros du flux LETEC du 12 décembre 2026, soit 48 stations, les lignes M2, M3 et M4 et 5 214 courses sur la période du 9 décembre 2026 au 14 février 2027. Les lignes et les horaires disponibles évoluent avec les publications.

## Vie privée et limites

- Le plan d’accès isolé utilise [Apple Plans](https://developer.apple.com/documentation/applemapsserverapi/) uniquement à la demande. Le serveur accepte un identifiant de station TEC et un indice d’entrée. Il transmet à Apple les coordonnées publiques de l’accès sélectionné pour obtenir une rue proche. Le navigateur reçoit un jeton MapKit JS temporaire limité au domaine. Les réponses géographiques d’Apple ne sont ni stockées ni reprises dans le routage ou les modèles 3D.
- Le rendu utilise [Mapbox Earcut](https://github.com/mapbox/earcut) localement pour les surfaces 3D et [Maki](https://github.com/mapbox/maki) pour les pictogrammes. La licence ISC d’Earcut figure dans `client/public/earcut-license.txt`. MyTEC ne charge aucun service hébergé de Mapbox et ne demande aucun jeton Mapbox.

- Ton navigateur conserve les identifiants des stations favorites et les paramètres de trajet, de carte et de suivi à bord. Les recherches récentes restent en mémoire pendant la session. MyTEC n’enregistre pas de trace GPS sur disque.
- Le texte de la recherche d’adresse est transmis aux services [ICAR du SPW](https://geoportail.wallonie.be/servicesweb-traitement) et [Photon](https://github.com/komoot/photon). Les coordonnées nécessaires au calcul à pied sont transmises au serveur MyTEC. Il calcule les chemins dans la région de Charleroi avec sa propre copie du réseau de rues. Si le réseau local de rues ne permet pas le calcul, les coordonnées nécessaires sont envoyées à [OSRM, hébergé par FOSSGIS](https://routing.openstreetmap.de/about.html). Les résultats restent temporairement en mémoire sur le serveur. La recherche d’itinéraires à pied est limitée à 60 km des stations.
- Les durées de marche sont estimées à partir des distances sur les voies piétonnes, avec une allure plus lente dans les escaliers. Les travaux, les accès fermés et les chemins privés peuvent être mal renseignés. Le détail de marche précise si le chemin commence ou se termine à plus de 30 m du point choisi. Si un tracé détaillé manque après le calcul des durées, les horaires et le reste du trajet restent visibles.
- Les voies visibles utilisent les courbes d’OpenStreetMap lorsque le parcours correspond aux stations et au sens publiés par le TEC. Un trajet inconnu utilise la trace GTFS. Les rames sont agrandies selon le zoom et leur articulation est une simulation. Un relevé cohérent proche de la voie est replacé dessus pour le dessin. Une position incohérente ou trop éloignée est affichée telle quelle. Les mesures GPS utilisées pour le suivi des arrêts restent inchangées.
- Les mesures de la boussole et les échantillons de mouvement sont analysés localement, sans historique enregistré ni transfert au VPS. Le calcul s’arrête quand la page est masquée, à la fermeture du guidage ou quand tu coupes les capteurs.
- Les annonces des 48 stations utilisent une seule piste française de 374 Kio. Elle est préparée à l’activation de la voix à bord ou lors d’un essai. Après chargement, la même page peut lire les annonces sans connexion. En cas d’échec ou de nouvelle station, la synthèse vocale de l’appareil privilégie une voix française locale. Selon les voix disponibles, le système peut utiliser une voix en ligne.
- Les coordonnées GPS du suivi à bord restent dans le navigateur. Les alertes à distance transmettent au serveur l’abonnement Web Push, la course, les indices des arrêts, le mode d’alerte et un identifiant aléatoire. Le téléphone peut confirmer un numéro d’arrêt pour éviter les doublons. Le service de notification du navigateur reçoit les messages chiffrés. Une notification peut révéler le nom de ta station sur l’écran verrouillé selon tes réglages Android.
- Le serveur conserve la paire de clés VAPID dans `.cache/push.sqlite` sur le volume privé `mytec-data`. Il y conserve les abonnements actifs jusqu’à la fin du suivi ou son expiration, au plus trois heures après activation et au plus trente minutes après l’arrivée prévue lors de l’inscription. Un seul suivi est actif par abonnement. Une notification d’essai expire en une minute. La clé privée reste sur le serveur qui l’a générée. Le Mac et le VPS ont des clés distinctes.
- [OpenFreeMap](https://openfreemap.org/) reçoit les requêtes des tuiles des zones consultées. Les indications de marche dépendent des chemins cartographiés et peuvent s’arrêter à proximité d’une entrée de station.
- Certaines perturbations décrites uniquement en texte demandent de consulter l’avis LETEC. Les courses identifiées comme supprimées et les arrêts signalés non desservis sont exclus du calcul.

### Crédits audio

La piste `client/audio/annonces-fr.mp3` est une synthèse locale de phrases de MyTEC et des noms des stations, réalisée avec [Piper](https://github.com/OHF-Voice/piper1-gpl) et la [voix fr_FR-siwis-medium](https://huggingface.co/rhasspy/piper-voices/blob/main/fr/fr_FR/siwis/medium/MODEL_CARD). La fiche de la voix cite le [corpus SIWIS de synthèse vocale française](https://doi.org/10.7488/ds/1705) de Junichi Yamagishi, Pierre-Edouard Honnet, Philip Garner et Alexandros Lazaridis, publié par l’Université d’Édimbourg sous [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.fr). Les prononciations ont été adaptées, les silences ajustés et les fragments assemblés en mono à 22 050 Hz. Les positions et durées en secondes figurent dans `client/audio/segments.json`. Le modèle vocal n’est pas livré avec le site.

## Développement

| Commande          | Fonction                                                                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `bun run dev`     | Interface Vite et API locales sur le port 5173                                                                             |
| `bun run refresh` | Réimporter les horaires depuis l’archive LETEC. Arrêter puis relancer le serveur pour lire immédiatement le nouvel extrait |
| `bun test`        | Tests hors ligne sur les données incluses et les mesures simulées                                                          |
| `bun run check`   | Vérification TypeScript, tests et compilation de production                                                                |
| `bun run format`  | Mise en forme Prettier                                                                                                     |

L’interface utilise React, MapLibre GL et Three.js. Le serveur Bun extrait le GTFS, normalise les trois flux GTFS-RT et effectue les recherches de lieux et de trajets piétons. Les calculs de calendrier, d’itinéraire et de progression sont partagés dans `shared/`.

### Actualiser les rues, les voies et le décor

Les extraits cartographiques sont fournis. Le lancement ordinaire utilise uniquement Bun. Pour les régénérer, télécharge [l’extrait francophone de Wallonie](https://download.openstreetmap.fr/extracts/europe/belgium/wallonia_french_community.osm.pbf) dans `.cache/wallonie.osm.pbf` et la [tuile d’altitudes N50 E004](https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N50_00_E004_00_DEM/Copernicus_DSM_COG_10_N50_00_E004_00_DEM.tif) dans `.cache/`. Utilise [uv](https://docs.astral.sh/uv/) avec Python 3.13 pour reconstruire les données dans cet ordre.

```sh
uv run --python 3.13 --no-project --with osmium==4.4.0 python server/extract_osm.py .cache/wallonie.osm.pbf
uv run --python 3.13 --no-project --with osmium==4.4.0 python server/extract_scenery.py .cache/wallonie.osm.pbf
uv run --python 3.13 --no-project --with rasterio==1.4.4 python server/extract_roofs.py --fetch
uv run --python 3.13 --no-project --with rasterio==1.4.4 python server/extract_sidewalks.py --fetch
uv run --python 3.13 --no-project --with rasterio==1.4.4 python server/extract_relief.py .cache/Copernicus_DSM_COG_10_N50_00_E004_00_DEM.tif
bun run check
```

Le premier script accepte `--rails-only` pour actualiser les voies, quais, tunnels et ponts sans recalculer la marche. L’option `--foot-only` régénère uniquement le graphe piéton. Le second regroupe les contours des bâtiments, les espaces verts, l’eau et les rues proches des lignes dans `data/scenery.json.gz`, sans noms ni adresses. La carte et la cabine ne chargent ce plan qu’une fois par session de page. Les modèles proches se construisent progressivement et les maillages éloignés sont libérés.

Le troisième complète ce fichier avec les profils de toit. L’option `--fetch` charge les emprises utiles du Service public de Wallonie dans `.cache/spw/`. Omets cette option pour recalculer les profils à partir du cache. Les données de hauteur du relief sont diffusées par tranches d’environ 3,5 m. Le script compare le profil au sol, la surface du toit et les corniches pour en déduire une forme plausible. Dans l’extrait fourni, 22 293 des 24 000 emprises ont donné un profil, dont 12 093 avec pente. Pour 57 emprises, les mesures aux deux extrémités favorisent un toit à quatre pans. Les hauteurs déclarées dans OpenStreetMap sont prioritaires. Si les deux sources manquent, le volume dépend du quartier et du type de bâtiment.

Après chaque modification du graphe ou du décor, exécute `server/extract_sidewalks.py`. Il projette les bords de voirie sur chacun des deux réseaux en tenant compte du sens des segments et des interdictions explicites. Le graphe conserve aussi les trottoirs déjà tracés séparément. Dans l’extrait fourni, les mesures complètent 5 095 tronçons pour la marche et 3 763 tronçons du décor. Une fois les mesures enregistrées dans `.cache/spw/`, tu peux omettre `--fetch`. Aucun parcours personnel n’est utilisé pour ce calcul.

Le dernier script produit `data/relief.json`, une grille à pas de 60 m qui dessine les coteaux lointains. La scène utilise un sol simplifié et des hauteurs d’ouvrages indicatives. Les détails architecturaux, le mobilier, les plantations dans les bois et les véhicules en stationnement sont illustratifs. Le navigateur n’envoie pas la position du voyageur aux services de relief.

L’importateur extrait les itinéraires ferroviaires M2, M3 et M4 dans les deux sens et les chemins piétons entre 4,17° et 4,62° E et entre 50,33° et 50,55° N. Il exclut notamment les autoroutes, les voies interdites aux piétons et les tronçons isolés. Le calcul conserve les identifiants distincts des intersections et les sens uniques piétons. Vérifie les relations dans le script si le réseau change. Relance le serveur après l’import.

Pour les accès piétons, `shared/stationAccess.ts` conserve les pavillons de Waterloo et de Palais et 13 entrées tirées de l’extrait wallon. Vérifie les nœuds `railway=subway_entrance` explicitement membres des relations OpenStreetMap `stop_area` 4139142, 4139143, 4139144, 4139147, 4139148, 6646706, 6646707, 6646712 et 19993720 avant de mettre ces points à jour. Une entrée non reliée à la station ne suffit pas pour déduire un accès piéton.

## Crédits

[LETEC · Open Data](https://data.belgianmobility.io/fr/data.html?agency=tec) · 12 décembre 2026 · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.fr). MyTEC filtre les données du métro, regroupe les quais, simplifie les libellés, combine les horaires et calcule les positions estimées. Application personnelle indépendante de LETEC.

Voies, chemins et décor © [contributeurs OpenStreetMap](https://www.openstreetmap.org/copyright). Les bases dérivées `data/rails.json`, `data/foot.json.gz` et `data/scenery.json.gz` sont disponibles sous [licence ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). Elles sont issues de [l’extrait de Wallonie d’OpenStreetMap France](https://download.openstreetmap.fr/extracts/europe/belgium/) récupéré le 13 décembre 2026 pour les rues piétonnes, les voies et le décor.

Fond de carte avec [OpenMapTiles](https://openmaptiles.org/) et OpenFreeMap. Calcul de marche distant avec OSRM. Modèle de rame 3D réalisé pour MyTEC.

### Relief et volumes

Le calcul des profils de toit et des trottoirs adapte les données du Service public de Wallonie sous [licence CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.fr). Les pieds de façade et les corniches viennent du [Projet Informatique de Cartographie Continue (PICC)](https://geoportail.wallonie.be/catalogue/b795de68-726c-4bdf-a62a-a42686aa5b6f.html). Les altitudes proviennent du [modèle numérique de surface](https://geoportail.wallonie.be/catalogue/5a4c28fe-d30c-493e-861e-a80ebc703b64.html) et du [modèle numérique de terrain](https://geoportail.wallonie.be/catalogue/a004e570-99d6-4fe5-b83d-49b774409278.html) de la Wallonie 2021–2022, version du 23 janvier 2024.

Les limites de chaussée sont adaptées de la couche [Voirie ligne du PICC](https://geoservices.wallonie.be/arcgis/rest/services/TOPOGRAPHIE/PICC_VDIFF/MapServer/20) du Service public de Wallonie sous [licence CC BY 4.0](https://creativecommons.org/licenses/by/4.0/deed.fr). Les décalages et raccords calculés par MyTEC sont des estimations.

Relief simplifié à l’horizon de la cabine, d’après [Copernicus DEM GLO-30](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM). Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.

### Références visuelles

Les modèles, motifs et couleurs sont dessinés pour MyTEC. L’[album de rénovation des tramways de Charleroi](https://presse.ch.letec.be/metro-de-charleroi-renovation-des-tramways-et-extension-de-la-ligne-m5-vers-les-viviers) a guidé le dessin des rames, du pupitre et des sièges. Les photographies ont servi de références visuelles uniquement. Le [rendu 3D d’Apple Plans](https://www.apple.com/newsroom/2021/09/apple-maps-introduces-new-ways-to-explore-major-cities-in-3d/) a guidé le choix des couleurs et la lisibilité des volumes. [Google Earth](https://earth.google.com/web/search/Charleroi,+Belgique/) a servi à comparer les grandes silhouettes du centre et de la vallée. Aucune image ni géométrie de ces services n’est intégrée.

- Le pupitre, les barres rouges, les sièges et les portes s’inspirent des [photos des rames rénovées publiées par le TEC](https://presse.ch.letec.be/metro-de-charleroi-renovation-des-tramways-et-extension-de-la-ligne-m5-vers-les-viviers).
- Les quais et l’éclairage s’appuient sur les [vues du réseau de Charleroi dans UrbanRail](https://www.urbanrail.net/eu/be/char/charleroi.htm), le [revêtement métallique de Piges](https://www.habillage-metallique-batiment.be/work/projet-metro-piges/) et les photographies de [Waterloo](<https://commons.wikimedia.org/wiki/File:Waterloo_metro_station_(Charleroi)_-_01.jpg>), [Leernes](https://commons.wikimedia.org/wiki/File:Quai_de_la_station_Leernes.jpg) et [Providence](https://commons.wikimedia.org/wiki/File:Charleroi_-_Providence_metro_station_-_2021-07-21_-_04.jpg).
- Pour les quais, les vues de [Waterloo](https://www.youtube.com/watch?v=jkz8wqKkt4A&t=270s) et de [Palais](https://www.youtube.com/watch?v=jkz8wqKkt4A&t=488s) ont guidé la disposition des voies, les teintes et l’éclairage. Les motifs muraux de Waterloo sont originaux. Les [travaux à Palais](https://presse.ch.letec.be/beaux-arts-devient-palais), [l’évolution de la station](https://www.charleroi-decouverte.be/pages/index.php?id=55) et les [écrans d’information des quais](https://www.telesambre.be/info/societe/de-nouveaux-ecrans-dinformation-aux-voyageurs-dans-le-metro-de-charleroi/75106) complètent ces vues.
- En surface, les volumes s’appuient sur les photographies de [l’accès côté square Hiernaux](https://commons.wikimedia.org/wiki/File:Charleroi_-_m%C3%A9tro_l%C3%A9ger_-_Station_Waterloo_-_entr%C3%A9e_depuis_le_square_Hiernaux_-_2021-07-18_-_01.jpg), de [l’entrée de Palais par ABR](https://www.abr-architects.be/fr/projets/metro-palais/) et du [tunnel de Piges](https://commons.wikimedia.org/wiki/File:M%C3%A9tro_l%C3%A9ger_de_Charleroi_-_station_Piges_-_tunnel_sous_le_terrils_des_Piges.jpg).
- Le centre reprend les volumes de [l’hôtel de ville et du Beffroi](https://www.charleroi-bouwmeester.be/actualite/la-place-charles-ii), de [Saint-Christophe](https://commons.wikimedia.org/wiki/File:Charleroi_-_%C3%A9glise_Saint-Christophe_vue_de_la_place_Charles_II_-_aout_2014.jpg), de la [Tour Bleue](https://www.hsbcad.com/cases/hotel-de-police-de-charleroi), du [Stade du Pays](https://www.sporting-charleroi.be/club/stade/) et de la [gare de Charleroi](https://presse.ch.letec.be/inauguration-du-quartier-de-la-gare-centrale-de-charleroi--un-exemple-de-multimodalite-dans-un-cadre-plus-vert-et-revitalise).
- Les autres repères sur le M2 s’inspirent notamment des vues de [la chapelle Saint-Ghislain](https://connaitrelawallonie.wallonie.be/culture-et-patrimoine/patrimoine/chapelle-saint-ghislain-de-dampremy), du [site industriel de Providence](https://commons.wikimedia.org/wiki/File:Providence_Charleroi_metro_station.jpg) et de [Notre-Dame de Marchienne](https://fr.wikipedia.org/wiki/%C3%89glise_Notre-Dame-de-Mis%C3%A9ricorde_de_Marchienne-au-Pont).
