import type { Language } from './i18n'
import { pageTitle, riderLinks, type PublicPage } from './riderLinks'
import { translator } from './i18n'

// These documents are generated for the website and bundled with the apps.
// Their text is independent of the user's location, route and settings.
type Local = readonly [string, string, string, string]
type Section = { title: Local; body: Local; links?: readonly [string, string][] }
export const revised = '2026-12-17'
const updated: Local = [
  'Mise à jour du 17 décembre 2026',
  'Bijgewerkt op 17 december 2026',
  'Stand 17. Dezember 2026',
  'Updated 17 December 2026',
]
const authority = 'https://www.autoriteprotectiondonnees.be/citoyen/agir'
const google = 'https://policies.google.com/privacy'
const legal: Section[] = [
  {
    title: [
      'Qui est derrière Haltigo ?',
      'Wie maakt Haltigo?',
      'Wer steht hinter Haltigo?',
      'Who runs Haltigo?',
    ],
    body: [
      'Haltigo Maps est un projet personnel indépendant consacré aux transports publics en Belgique. L’accès au site et aux applications est gratuit et sans compte. Haltigo ne vend pas de billets et ne représente aucun transporteur.',
      'Haltigo Maps is een onafhankelijk persoonlijk project over het openbaar vervoer in België. De website en de apps zijn gratis en werken zonder account. Haltigo verkoopt geen tickets en vertegenwoordigt geen vervoerder.',
      'Haltigo Maps ist ein unabhängiges persönliches Projekt zum öffentlichen Verkehr in Belgien. Website und Apps sind kostenlos und ohne Konto nutzbar. Haltigo verkauft keine Fahrkarten und vertritt kein Verkehrsunternehmen.',
      'Haltigo Maps is an independent personal project about public transport in Belgium. The website and apps are free to use without an account. Haltigo does not sell tickets or represent any operator.',
    ],
  },
  {
    title: [
      'Horaires et positions',
      'Dienstregelingen en posities',
      'Fahrzeiten und Positionen',
      'Timetables and positions',
    ],
    body: [
      'Les horaires et informations de circulation proviennent notamment de la SNCB, du TEC, de la STIB et de De Lijn, via Belgian Mobility Company. Les positions et heures peuvent être estimées ou décalées. Vérifie les écrans en station, les annonces à bord et les consignes du transporteur avant de monter, de changer ou de descendre.',
      'Dienstregelingen en reisinformatie komen onder meer van NMBS, TEC, MIVB en De Lijn via Belgian Mobility Company. Tijden en posities kunnen geschat zijn of afwijken. Controleer de schermen in het station, de omroepberichten en de instructies van de vervoerder voor je instapt, overstapt of uitstapt.',
      'Fahrpläne und Verkehrsmeldungen stammen unter anderem von SNCB, TEC, STIB und De Lijn über Belgian Mobility Company. Zeiten und Positionen können geschätzt sein oder abweichen. Achte beim Ein-, Um- und Aussteigen auf die Anzeigen, Ansagen und Hinweise des Verkehrsunternehmens.',
      'Timetables and travel updates come from sources including SNCB, TEC, STIB and De Lijn via Belgian Mobility Company. Times and positions may be estimated or delayed. Check station displays, on-board announcements and operator instructions before boarding, changing or getting off.',
    ],
    links: [['Belgian Mobility Company', 'https://data.belgianmobility.io/']],
  },
  {
    title: [
      'Carte et réutilisation',
      'Kaart en hergebruik',
      'Karte und Weiterverwendung',
      'Map and reuse',
    ],
    body: [
      'Les mentions des cartes, licences et sources de données figurent aussi dans l’application. Les cartes utilisent notamment Google Maps, OpenStreetMap et les données du Service public de Wallonie. Les noms et logos appartiennent à leurs titulaires. La réutilisation des données et composants dépend des licences de chaque source.',
      'Kaartvermeldingen, licenties en gegevensbronnen staan ook in de app. De kaarten gebruiken onder meer Google Maps, OpenStreetMap en gegevens van de Waalse overheid. Namen en logo’s behoren toe aan hun houders. Hergebruik van gegevens en onderdelen valt onder de licenties van elke bron.',
      'Die App enthält weitere Kartenhinweise, Lizenzen und Datenquellen. Die Karten verwenden unter anderem Google Maps, OpenStreetMap und Daten der Wallonischen Region. Namen und Logos gehören ihren jeweiligen Inhabern. Für die Weiterverwendung von Daten und Komponenten gelten die Lizenzen der einzelnen Quellen.',
      'The app also lists map credits, licences and data sources. Maps use Google Maps, OpenStreetMap and data from the Walloon Public Service, among others. Names and logos belong to their owners. Each source’s licence governs the reuse of its data and components.',
    ],
    links: [
      ['© OpenStreetMap contributors · ODbL', 'https://www.openstreetmap.org/copyright'],
      ['SPW', 'https://geoportail.wallonie.be/'],
      ['Google Maps', 'https://www.google.com/help/terms_maps/'],
    ],
  },
  {
    title: [
      'Hébergement et liens externes',
      'Hosting en externe links',
      'Hosting und externe Links',
      'Hosting and external links',
    ],
    body: [
      'Le site est servi par le serveur de Haltigo via Cloudflare. Proton Mail assure la messagerie. Les liens externes ouvrent des services soumis à leurs propres conditions. Un soutien sur Buy Me a Coffee est entièrement facultatif et ne donne aucun avantage dans Haltigo.',
      'De website draait op de server van Haltigo via Cloudflare. Proton Mail verzorgt de e-mail. Externe diensten hebben hun eigen voorwaarden. Bijdragen via Buy Me a Coffee zijn volledig vrijwillig en geven geen extra voordelen in Haltigo.',
      'Die Website wird vom Haltigo-Server über Cloudflare bereitgestellt. Proton Mail übernimmt den E-Mail-Verkehr. Für externe Dienste gelten deren eigene Bedingungen. Beiträge über Buy Me a Coffee sind freiwillig und gewähren keine Vorteile in Haltigo.',
      'Haltigo’s server delivers the website through Cloudflare. Proton Mail handles email. External links open services governed by their own terms. Contributions via Buy Me a Coffee are entirely optional and give no extra benefits in Haltigo.',
    ],
  },
]
const privacy: Section[] = [
  {
    title: [
      'À qui t’adresser ?',
      'Bij wie kun je terecht?',
      'An wen kannst du dich wenden?',
      'Who to contact',
    ],
    body: [
      'Haltigo Maps est un projet personnel indépendant. Pour joindre la personne qui décide de l’utilisation de tes données sur le site et dans les applications, écris à l’adresse de contact indiquée ici. Tu peux consulter les horaires sans compte, sans activer ton GPS et sans participer au partage.',
      'Haltigo Maps is een onafhankelijk persoonlijk project. Via het contactadres op deze pagina bereik je de persoon die beslist hoe de website en de apps je gegevens gebruiken. Je kunt dienstregelingen bekijken zonder account, gps of deelname aan het delen.',
      'Haltigo Maps ist ein unabhängiges persönliches Projekt. Über die hier angegebene Kontaktadresse erreichst du die Person, die über die Verwendung deiner Daten auf der Website und in den Apps entscheidet. Fahrpläne kannst du ohne Konto, GPS oder Teilnahme am Datenaustausch ansehen.',
      'Haltigo Maps is an independent personal project. Use the contact address here to reach the person who decides how your data is used on the website and in the apps. Check timetables without an account, GPS or sharing with other travellers.',
    ],
  },
  {
    title: [
      'Tes recherches et tes trajets',
      'Je zoekopdrachten en reizen',
      'Deine Suchen und Fahrten',
      'Searches and journeys',
    ],
    body: [
      'Pour répondre à tes demandes, Haltigo reçoit le texte recherché, les arrêts, zones de carte, heures ou points nécessaires au calcul. Si tu choisis « Ma position », ces points peuvent inclure tes coordonnées. Certaines recherches dès trois caractères passent par ICAR du SPW et Photon de Komoot. Les marches peuvent être calculées par Google Routes ou OSRM de FOSSGIS. Le serveur garde certaines réponses de recherche en mémoire pendant 5 minutes au maximum et les marches locales ou OSRM pendant 10 minutes au maximum.',
      'Om je vraag te beantwoorden krijgt Haltigo de nodige zoektekst, haltes, kaartgebieden, tijden of routepunten. Kies je “Mijn locatie”, dan kunnen die punten je coördinaten bevatten. Sommige zoekopdrachten vanaf drie tekens gaan naar ICAR van de SPW en Photon van Komoot. Wandelroutes kunnen via Google Routes of OSRM van FOSSGIS lopen. De server bewaart sommige zoekresultaten maximaal 5 minuten en lokale of OSRM-wandelroutes maximaal 10 minuten in het geheugen.',
      'Für deine Anfrage erhält Haltigo den Suchtext, Haltestellen, Kartenausschnitte, Zeiten oder benötigte Wegpunkte. Bei „Mein Standort“ können diese deine Koordinaten enthalten. Einzelne Suchen ab drei Zeichen gehen an ICAR des SPW und Photon von Komoot. Fußwege können mit Google Routes oder OSRM von FOSSGIS berechnet werden. Der Server hält bestimmte Suchergebnisse bis zu 5 Minuten und lokale oder OSRM-Fußwege bis zu 10 Minuten im Arbeitsspeicher.',
      'To fulfil your request, Haltigo receives the search text, stops, map areas, times or route points required. If you choose “My location”, those points may include your coordinates. Some searches of three or more characters go to ICAR (SPW) and Komoot’s Photon. Google Routes or FOSSGIS’s OSRM may calculate walking routes. The server keeps some search responses in memory for up to 5 minutes and local or OSRM walking routes for up to 10 minutes.',
    ],
  },
  {
    title: ['Carte et connexion', 'Kaart en verbinding', 'Karte und Verbindung', 'Map and connection'],
    body: [
      'Cloudflare et le serveur reçoivent les informations de connexion, dont ton adresse IP, pour acheminer et protéger les requêtes. Le compteur de protection de Haltigo utilise un identifiant temporaire dérivé de cette adresse qui change chaque minute. Selon la vue, Google Maps ou OpenFreeMap reçoit l’adresse IP et les zones affichées. Google peut aussi traiter les recherches effectuées dans ses outils, des identifiants techniques, des données d’utilisation et des diagnostics. Sur le site, tu peux couper la carte Google dans Paramètres → Carte.',
      'Cloudflare en de server krijgen verbindingsgegevens, waaronder je IP-adres, om aanvragen door te sturen en te beveiligen. De beveiligingsteller van Haltigo gebruikt een tijdelijke code afgeleid van dat adres die elke minuut verandert. Afhankelijk van de kaart krijgt Google Maps of OpenFreeMap het IP-adres en de getoonde gebieden. Google kan ook zoekopdrachten in zijn tools, technische identificatoren, gebruiksgegevens en diagnostiek verwerken. Op de website kun je Google Maps uitschakelen via Instellingen → Kaart.',
      'Cloudflare und der Server erhalten Verbindungsdaten wie deine IP-Adresse zur Übertragung und zum Schutz der Anfragen. Haltigos Schutzmechanismus nutzt eine daraus abgeleitete Kennung, die sich jede Minute ändert. Je nach Ansicht erhält Google Maps oder OpenFreeMap die IP-Adresse und die angezeigten Gebiete. Google kann auch Suchanfragen in seinen Werkzeugen, technische Kennungen, Nutzungs- und Diagnosedaten verarbeiten. Auf der Website kannst du Google Maps unter Einstellungen → Karte ausschalten.',
      'Cloudflare and the server receive connection information including your IP address to route and protect requests. Haltigo limits requests with a temporary code derived from that address that changes every minute. Depending on the view, Google Maps or OpenFreeMap receives your IP address and the areas displayed. Google may also process searches in its tools, technical identifiers, usage and diagnostic data. On the website you can disable Google Maps in Settings → Map.',
    ],
    links: [
      ['Google', google],
      ['Cloudflare', 'https://www.cloudflare.com/privacypolicy/'],
      ['OpenFreeMap', 'https://openfreemap.org/'],
    ],
  },
  {
    title: [
      'Position et capteurs',
      'Locatie en sensoren',
      'Standort und Sensoren',
      'Location and sensors',
    ],
    body: [
      'Avec ton accord, la localisation sert à trouver les arrêts proches et à te guider, y compris écran verrouillé lors d’un suivi actif sur téléphone. La boussole, les pas et les accélérations sont analysés sur ton appareil. Haltigo ne reçoit pas les mesures brutes de tes capteurs. Tu peux couper le suivi et les capteurs, ou retirer les autorisations dans les réglages de ton appareil. Tu peux toujours choisir un arrêt manuellement.',
      'Met je toestemming helpt je locatie om haltes te vinden en je te begeleiden, ook met vergrendeld scherm tijdens een actieve reis op je telefoon. Kompas, stappen en versnellingen worden op je apparaat verwerkt. Haltigo ontvangt geen ruwe sensormetingen. Stop de begeleiding, schakel sensoren uit of trek rechten in via je apparaatinstellingen. Je kunt altijd zelf een halte kiezen.',
      'Mit deiner Einwilligung hilft dein Standort, Haltestellen zu finden und dich bei aktiver Begleitung auf dem Telefon auch mit gesperrtem Bildschirm zu führen. Kompass, Schritte und Beschleunigung werden auf deinem Gerät ausgewertet. Haltigo empfängt keine Rohdaten der Sensoren. Du kannst die Begleitung beenden, Sensoren abschalten oder Berechtigungen entziehen. Haltestellen sind weiterhin manuell wählbar.',
      'With your permission, location helps find nearby stops and guide you, including with your phone locked during active tracking. Compass, steps and acceleration are processed on your device. Haltigo doesn’t receive raw sensor readings. End tracking, disable sensors or revoke access in your device settings at any time. You can still select a stop manually.',
    ],
  },
  {
    title: [
      'Aide entre voyageurs',
      'Hulp tussen reizigers',
      'Gegenseitige Hilfe',
      'Traveller assistance',
    ],
    body: [
      'Le partage est désactivé par défaut. Si tu participes pour un trajet, le serveur et les téléphones proches peuvent échanger un repère de trajet, des identifiants temporaires, une progression approximative entre arrêts et une heure. Cela peut indiquer ta présence sur cette ligne. Ni nom ni coordonnées GPS brutes ne sont partagés par ce relais. Le serveur écarte les mesures de plus de 18 secondes et supprime les participations après 90 secondes sans mise à jour, au prochain nettoyage toutes les 5 secondes. Désactive le partage à tout moment. Il s’arrête aussi à la descente.',
      'Delen staat standaard uit. Als je voor een reis deelneemt, kunnen de server en telefoons in de buurt een ritcode, tijdelijke identificatoren, een geschatte voortgang tussen haltes en een tijdstip uitwisselen. Hieruit kan blijken dat je op die lijn zit. De verbinding deelt geen naam of ruwe gps-coördinaten. De server negeert metingen ouder dan 18 seconden en verwijdert deelnemers na 90 seconden zonder update bij de volgende opschoning om de 5 seconden. Je kunt altijd stoppen. Delen stopt ook bij het uitstappen.',
      'Die Teilnahme ist zunächst aus. Bei deiner Teilnahme für eine Fahrt können der Server und Telefone in der Nähe eine Fahrtkennung, temporäre Kennungen, den ungefähren Fortschritt zwischen Halten und die Uhrzeit austauschen. Daraus kann deine Anwesenheit auf der Linie hervorgehen. Der Austausch enthält weder Namen noch GPS-Rohkoordinaten. Der Server verwirft Messungen nach 18 Sekunden und löscht Einträge nach 90 Sekunden ohne Aktualisierung beim nächsten Bereinigungslauf alle 5 Sekunden. Du kannst jederzeit aufhören. Beim Aussteigen endet die Teilnahme.',
      'Sharing is off by default. If you opt in for a journey, the server and nearby phones may exchange a journey code, temporary identifiers, approximate progress between stops and a time. This can reveal your presence on a line. The relay shares no names or raw GPS coordinates. The server ignores readings older than 18 seconds and removes entries after 90 seconds without an update at the next clean-up, every 5 seconds. You can stop sharing at any time. It also stops when you get off.',
    ],
  },
  {
    title: [
      'Notifications et annonces',
      'Meldingen en omroepen',
      'Mitteilungen und Ansagen',
      'Notifications and announcements',
    ],
    body: [
      'Pour les alertes web choisies, Haltigo enregistre un abonnement de notification, la course et les arrêts. Le service de notification de ton navigateur transporte le message chiffré. L’envoi cesse quand tu l’arrêtes ou à destination, avec une limite de 3 heures pour le suivi. En cas de coupure, la demande d’arrêt peut attendre la reconnexion. Masque les aperçus sur l’écran verrouillé si tu souhaites garder les arrêts privés. Selon ton appareil, une voix en ligne peut recevoir le texte à lire.',
      'Voor gekozen webmeldingen bewaart Haltigo een meldingsabonnement, de rit en de haltes. De meldingsdienst van je browser verzendt het versleutelde bericht. Meldingen stoppen op jouw verzoek of bij aankomst, met een volglimiet van 3 uur. Zonder verbinding kan het stopverzoek wachten tot je weer online bent. Verberg voorvertoningen op je vergrendelscherm om haltes privé te houden. Een online stem kan de voor te lezen tekst ontvangen.',
      'Für aktivierte Webmeldungen speichert Haltigo ein Benachrichtigungsabo, die Fahrt und die Haltestellen. Der Benachrichtigungsdienst des Browsers überträgt die verschlüsselte Nachricht. Die Meldungen enden auf deinen Wunsch oder am Ziel, die Verfolgung nach spätestens 3 Stunden. Offline kann der Stoppbefehl auf die Verbindung warten. Blende Vorschauen auf dem Sperrbildschirm aus, um Haltestellen privat zu halten. Online-Stimmen können den vorzulesenden Text erhalten.',
      'For web alerts you enable, Haltigo stores a notification subscription, service and stops. Your browser’s push service carries the encrypted message. Alerts stop when you end them or reach your destination. Tracking has a 3-hour limit. If offline, a stop request may wait until you reconnect. Hide lock screen previews to keep stops private. An online voice service may receive the text to read aloud.',
    ],
  },
  {
    title: [
      'Ce qui reste sur ton appareil',
      'Wat op je apparaat blijft',
      'Was auf deinem Gerät bleibt',
      'What stays on your device',
    ],
    body: [
      'Haltigo mémorise tes choix de langue, tes réglages, tes favoris et les ressources hors ligne. Les départs enregistrés d’un favori restent utilisables 24 heures. Les compteurs de carte couvrent 32 jours. Tu peux retirer un favori ou effacer les données du site ou de l’application. Cela efface aussi tes choix. Haltigo n’ajoute pas de traceur publicitaire. Les liens externes, dont Buy Me a Coffee, s’ouvrent à ta demande.',
      'Haltigo onthoudt je taal, instellingen, favorieten en offlinebestanden. Opgeslagen vertrekken van een favoriet zijn 24 uur bruikbaar. Kaarttellers bestrijken 32 dagen. Verwijder een favoriet of wis de website- of appgegevens. Daarmee wis je ook je keuzes. Haltigo voegt geen advertentietrackers toe. Externe links zoals Buy Me a Coffee openen alleen op jouw verzoek.',
      'Haltigo speichert Sprache, Einstellungen, Favoriten und Offline-Dateien. Gespeicherte Abfahrten eines Favoriten sind 24 Stunden nutzbar. Die Kartenzähler decken 32 Tage ab. Du kannst Favoriten entfernen oder die Website- bzw. App-Daten samt Einstellungen löschen. Haltigo setzt keine Werbetracker ein. Externe Links wie Buy Me a Coffee öffnen sich auf deinen Wunsch.',
      'Haltigo remembers your language, settings, favourites and offline resources. Saved departures for a favourite are usable for 24 hours. Map counters cover 32 days. You can remove a favourite or clear site or app data, which also removes your settings. Haltigo adds no advertising trackers. External links such as Buy Me a Coffee open at your request.',
    ],
  },
  {
    title: ['Si tu nous écris', 'Als je ons mailt', 'Wenn du uns schreibst', 'If you email us'],
    body: [
      'Ta messagerie prépare un brouillon que tu peux modifier. Si tu l’envoies, Proton Mail reçoit ton adresse, le contenu et les éventuelles pièces jointes pour nous permettre de répondre. Limite ton message aux éléments nécessaires. La correspondance est à conserver uniquement le temps de traiter la demande, puis, en cas d’obligation légale ou de litige, le temps nécessaire à cette fin.',
      'Je mailapp maakt een bewerkbaar concept. Verstuur je het, dan ontvangt Proton Mail je adres, bericht en eventuele bijlagen zodat we kunnen antwoorden. Deel alleen wat nodig is. We bewaren correspondentie alleen voor de afhandeling van je verzoek en daarna voor zover nodig voor een wettelijke verplichting of een geschil.',
      'Deine Mail-App öffnet einen bearbeitbaren Entwurf. Beim Versand erhält Proton Mail deine Adresse, deine Nachricht und eventuelle Anhänge zur Beantwortung. Teile nur das Nötige mit. Die Korrespondenz soll nur zur Bearbeitung und gegebenenfalls so lange wie für eine rechtliche Pflicht oder einen Streitfall nötig aufbewahrt werden.',
      'Your email app prepares an editable draft. If you send it, Proton Mail receives your address, message and any attachments so we can respond. Only include what is necessary. Correspondence should be kept only while handling the request and, where required, for a legal obligation or dispute.',
    ],
    links: [['Proton Mail', 'https://proton.me/mail/privacy-policy']],
  },
  {
    title: [
      'Pourquoi ce traitement ?',
      'Waarom verwerken we gegevens?',
      'Rechtsgrundlagen',
      'Why data is processed',
    ],
    body: [
      'Pour fournir les horaires, la carte et les itinéraires demandés, limiter les abus et répondre aux messages, Haltigo s’appuie sur son intérêt légitime à offrir un service utile et sûr (art. 6.1.f du RGPD). Le suivi facultatif, les notifications, l’usage des capteurs et le partage reposent sur ton consentement (art. 6.1.a). Tu peux le retirer sans effet sur les traitements déjà effectués. Le traitement des demandes de droits relève d’une obligation légale (art. 6.1.c).',
      'Om gevraagde tijden, kaarten en routes te tonen, misbruik te beperken en berichten te beantwoorden beroept Haltigo zich op het gerechtvaardigd belang om een nuttige en veilige dienst te bieden (art. 6.1.f AVG). Optioneel volgen, meldingen, sensoren en delen berusten op toestemming (art. 6.1.a). Intrekken heeft geen gevolgen voor eerdere rechtmatige verwerkingen. Verzoeken over je rechten behandelen is wettelijk verplicht (art. 6.1.c).',
      'Für angeforderte Fahrpläne, Karten und Routen, den Schutz vor Missbrauch und die Beantwortung von Nachrichten nutzt Haltigo sein berechtigtes Interesse an einem sicheren und nützlichen Dienst (Art. 6 Abs. 1 f DSGVO). Freiwillige Begleitung, Benachrichtigungen, Sensoren und Teilen beruhen auf deiner Einwilligung (Art. 6 Abs. 1 a). Ein Widerruf wirkt für die Zukunft. Anfragen zu deinen Rechten bearbeiten wir aufgrund einer rechtlichen Pflicht (Art. 6 Abs. 1 c).',
      'For requested times, maps and routes, preventing abuse and answering messages, Haltigo relies on its legitimate interest in providing a useful and secure service (GDPR Art. 6(1)(f)). Optional tracking, notifications, sensor use and sharing rely on consent (Art. 6(1)(a)). Withdrawing it does not affect earlier lawful processing. Handling data rights requests is a legal obligation (Art. 6(1)(c)).',
    ],
  },
  {
    title: [
      'Prestataires et pays',
      'Dienstverleners en landen',
      'Anbieter und Länder',
      'Providers and countries',
    ],
    body: [
      'Les services de carte, de protection, de notification et de messagerie peuvent traiter des données en dehors de l’Espace économique européen, notamment en Suisse pour Proton et aux États-Unis pour certains services. La Suisse bénéficie d’une décision d’adéquation. Pour les autres pays, les garanties dépendent du prestataire et du transfert, par exemple une décision d’adéquation applicable ou des clauses contractuelles types. Tu peux demander les détails et une copie des garanties à l’adresse de contact. Consulte les politiques des services externes pour leurs propres traitements et durées.',
      'Kaart-, beveiligings-, meldings- en maildiensten kunnen gegevens buiten de Europese Economische Ruimte verwerken, onder meer in Zwitserland voor Proton en in de Verenigde Staten voor sommige diensten. Voor Zwitserland geldt een adequaatheidsbesluit. Andere waarborgen hangen af van de aanbieder en doorgifte, zoals een toepasselijk adequaatheidsbesluit of standaardcontractbepalingen. Vraag details en een kopie via het contactadres. Raadpleeg de verklaringen van externe diensten voor hun eigen verwerkingen en termijnen.',
      'Karten-, Sicherheits-, Benachrichtigungs- und Maildienste können Daten außerhalb des Europäischen Wirtschaftsraums verarbeiten, insbesondere in der Schweiz bei Proton und bei einigen Diensten in den USA. Für die Schweiz gilt ein Angemessenheitsbeschluss. Andere Garantien hängen von Anbieter und Übermittlung ab, etwa ein anwendbarer Angemessenheitsbeschluss oder Standardvertragsklauseln. Details und eine Kopie kannst du über die Kontaktadresse anfordern. Für eigene Verarbeitungen und Fristen gelten die Hinweise der externen Dienste.',
      'Map, security, notification and email providers may process data outside the European Economic Area, including in Switzerland for Proton and in the United States for certain services. Switzerland has an adequacy decision. Other safeguards depend on the provider and transfer, such as an applicable adequacy decision or standard contractual clauses. Request details and a copy of the safeguards via the contact address. See each external service’s policy for its own processing and retention periods.',
    ],
    links: [
      [
        'European Commission',
        'https://commission.europa.eu/law/law-topic/data-protection/international-dimension-data-protection/adequacy-decisions_en',
      ],
    ],
  },
  {
    title: ['Tes droits', 'Je rechten', 'Deine Rechte', 'Your rights'],
    body: [
      'Tu peux demander l’accès à tes données, leur rectification, leur effacement ou la limitation du traitement. Selon le cas, tu peux aussi demander leur portabilité et t’opposer aux traitements fondés sur l’intérêt légitime. Une réponse est due en principe dans un mois. Tu peux introduire une réclamation auprès de l’Autorité de protection des données en Belgique ou de l’autorité compétente près de chez toi. Aucune décision automatisée ayant un effet juridique ou comparable n’est prise sur toi.',
      'Je kunt inzage, verbetering, verwijdering of beperking van de verwerking vragen. Waar van toepassing kun je overdraagbaarheid vragen en bezwaar maken tegen verwerkingen op basis van gerechtvaardigd belang. Je krijgt in principe binnen een maand antwoord. Je kunt een klacht indienen bij de Belgische Gegevensbeschermingsautoriteit of een bevoegde toezichthouder bij jou in de buurt. Er zijn geen geautomatiseerde beslissingen met juridische of vergelijkbare gevolgen voor jou.',
      'Du kannst Auskunft, Berichtigung, Löschung oder Einschränkung der Verarbeitung verlangen. Je nach Fall hast du das Recht auf Datenübertragbarkeit und Widerspruch gegen eine Verarbeitung auf Grundlage berechtigter Interessen. Die Antwort erfolgt grundsätzlich innerhalb eines Monats. Du kannst dich bei der belgischen Datenschutzbehörde oder deiner zuständigen Aufsichtsbehörde beschweren. Es gibt keine automatisierten Entscheidungen mit rechtlichen oder ähnlich erheblichen Folgen für dich.',
      'You can request access, correction, erasure or restriction of processing. Where applicable, you can request data portability and object to processing based on legitimate interests. A response is normally due within one month. You can complain to the Belgian Data Protection Authority or your local supervisory authority. No automated decisions with legal or similarly significant effects are made about you.',
    ],
    links: [['APD · GBA', authority]],
  },
]
export const notices = ['privacy', 'legal'] as const
export type Notice = Exclude<PublicPage, 'contact'>
export function riderInfo(lang: Language) {
  const column = { fr: 0, nl: 1, de: 2, en: 3 } as const
  const local = (texts: Local) => texts[column[lang]]
  const document = (name: Notice) => ({
    title: translator(lang)(pageTitle[name]),
    sections: (name === 'privacy' ? privacy : legal).map((s) => ({
      title: local(s.title),
      body: local(s.body),
      links: (s.links ?? []).map(([label, url]) => ({ label, url })),
    })),
  })
  return {
    lang,
    links: riderLinks(lang),
    updated: local(updated),
    legal: document('legal'),
    privacy: document('privacy'),
  }
}
