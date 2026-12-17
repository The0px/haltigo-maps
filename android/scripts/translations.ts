import { messages } from '../../shared/messages'

// The native screens and the background service read the same catalogue.
// Keep shared labels in the main catalogue.
const native = {
  'Tu peux utiliser Haltigo en anglais et nous écrire depuis les paramètres.': [
    'Je kunt Haltigo nu in het Engels gebruiken en ons mailen via de instellingen.',
    'Du kannst Haltigo jetzt auf Englisch nutzen und uns über die Einstellungen schreiben.',
    'You can now use Haltigo in English and email us from Settings.',
  ],
  '{0} h {1}': ['{0} u {1}', '{0}:{1} Std.', '{0} h {1}'],
  'L’étoile garde cet arrêt dans tes favoris.': [
    'Met de ster bewaar je deze halte.',
    'Der Stern speichert die Haltestelle.',
    'The star saves this stop to your favourites.',
  ],
  'Essaie « Arriver avant ». La marche est comprise.': [
    'Probeer ‘Aankomst vóór’. De wandeltijd telt mee.',
    'Probiere „Ankunft bis“. Der Fußweg zählt mit.',
    'Try “Arrive by”. Walking time is included.',
  ],
  'Touche M2 pour voir cette ligne seule.': [
    'Tik op M2 om alleen die lijn te zien.',
    'Tippe auf M2, um nur diese Linie zu sehen.',
    'Tap M2 to show just this line.',
  ],
  'Monte et suis les arrêts.': [
    'Stap in en volg de haltes.',
    'Einsteigen und Halte verfolgen.',
    'Get on and follow the stops.',
  ],
  Apparence: ['Uiterlijk', 'Darstellung', 'Appearance'],
  Thème: ['Thema', 'Design', 'Theme'],
  Système: ['Systeem', 'System', 'System'],
  Clair: ['Licht', 'Hell', 'Light'],
  Sombre: ['Donker', 'Dunkel', 'Dark'],
  'Étape {0} sur {1}': ['Stap {0} van {1}', 'Schritt {0} von {1}', 'Step {0} of {1}'],
  'Exemple à Charleroi': ['Voorbeeld in Charleroi', 'Beispiel in Charleroi', 'Example in Charleroi'],
  'Ajouté aux favoris': ['Toegevoegd aan favorieten', 'Zu Favoriten hinzugefügt', 'Added to favourites'],
  'Arrivée à {0}': ['Aankomst om {0}', 'Ankunft um {0}', 'Arrival at {0}'],
  'Ligne {0} sélectionnée': ['Lijn {0} geselecteerd', 'Linie {0} ausgewählt', 'Line {0} selected'],
  'Choisis ton heure d’arrivée': [
    'Kies je aankomsttijd',
    'Wähle deine Ankunftszeit',
    'Choose your arrival time',
  ],
  'Touche un arrêt pour voir les départs. Essaie l’étoile pour le retrouver dans Favoris.': [
    'Tik op een halte om te zien wat er vertrekt. Probeer het sterretje om de halte bij je favorieten te zetten.',
    'Tippe auf eine Haltestelle für die Abfahrten. Mit dem Stern findest du sie unter Favoriten wieder.',
    'Tap a stop to see departures. Try the star to save it to Favourites.',
  ],
  'Renseigne ton départ et ta destination. Touche « Arriver avant » pour fixer l’heure. La marche est comprise.':
    [
      'Vul je vertrekpunt en bestemming in. Tik op ‘Aankomst vóór’ om een tijd te kiezen. De wandeltijd telt mee.',
      'Gib Start und Ziel ein. Tippe auf „Ankunft bis“, um die Uhrzeit zu wählen. Der Fußweg ist eingerechnet.',
      'Enter your starting point and destination. Tap “Arrive by” to set the time. Walking time is included.',
    ],
  'Dans « Transports », choisis ton réseau et ton mode de transport. Essaie le M2 pour ne voir que cette ligne.':
    [
      'Kies je vervoerder en vervoermiddel bij ‘Vervoer’. Probeer M2 om alleen die lijn te zien.',
      'Wähle unter „Verkehrsmittel“ das Netz und das Verkehrsmittel aus. Tippe auf M2, um nur diese Linie zu sehen.',
      'In Transport, choose your network and mode of transport. Try M2 to show just that line.',
    ],
  'Touche un véhicule sur la carte. Quand tu montes, touche « Je suis à bord » pour suivre les arrêts. Le signe ≈ indique une estimation.':
    [
      'Tik op een voertuig op de kaart. Tik bij het instappen op ‘Ik ben ingestapt’ om de haltes te volgen. ≈ betekent dat het om een schatting gaat.',
      'Tippe auf ein Fahrzeug auf der Karte. Tippe beim Einsteigen auf „Ich bin eingestiegen“, um den Haltestellen zu folgen. ≈ steht für eine Schätzung.',
      'Tap a vehicle on the map. When you get on, tap “I’m on board” to track stops. The ≈ symbol means it’s an estimate.',
    ],
  'Sur ton iPhone, tu peux maintenant activer ou désactiver « Capteurs du téléphone » dans les paramètres. Les mesures restent sur ton iPhone.':
    [
      'Je kunt ‘Telefoonsensoren’ nu aan- of uitzetten in de instellingen. De metingen blijven op je iPhone.',
      'Auf deinem iPhone kannst du „Telefonsensoren“ jetzt in den Einstellungen ein- oder ausschalten. Die Messwerte bleiben auf deinem iPhone.',
      'You can now turn “Phone sensors” on or off in Settings. Readings stay on your iPhone.',
    ],
  'La carte suit ton rythme': [
    'De kaart volgt je tempo',
    'Die Karte folgt deinem Tempo',
    'The map moves at your pace',
  ],
  'Quand une nouvelle position arrive, ton bus ou ton métro se déplace plus doucement le long de la ligne.':
    [
      'Als er een nieuwe positie binnenkomt, beweegt je bus of metro vloeiender langs de lijn.',
      'Bei einer neuen Positionsmeldung bewegt sich dein Bus oder deine Bahn flüssiger entlang der Strecke.',
      'When a new position comes in, your bus or metro moves more smoothly along the line.',
    ],
  'Après « Je suis à bord », la carte utilise ta vitesse et les mouvements de ton téléphone pour mieux suivre le trajet.':
    [
      'Na ‘Ik ben ingestapt’ gebruikt de kaart je snelheid en de bewegingen van je telefoon om je rit beter te volgen.',
      'Nach dem Tippen auf „Ich bin eingestiegen“ folgt die Karte deiner Fahrt mithilfe deiner Geschwindigkeit und der Bewegungen deines Telefons.',
      'After you tap “I’m on board”, the map uses your speed and your phone’s movement to follow your journey more closely.',
    ],
  'Tu peux désactiver les capteurs du téléphone dans les paramètres. Les mesures restent sur ton téléphone.':
    [
      'Je kunt de telefoonsensoren uitschakelen in de instellingen. De metingen blijven op je telefoon.',
      'Du kannst die Telefonsensoren in den Einstellungen ausschalten. Die Messwerte bleiben auf deinem Telefon.',
      'You can turn off phone sensors in Settings. Readings stay on your phone.',
    ],
  'Garde ta rame en vue': ['Houd je metro in beeld', 'Deine Bahn im Blick', 'Keep your train in sight'],
  'Après « Je suis à bord », ta rame reste visible dans le tunnel tant que Haltigo peut estimer ta position. Le signe ≈ indique une estimation.':
    [
      'Tik op ‘Ik ben ingestapt’ om je metro ook in de tunnel te zien zolang Haltigo je positie kan schatten. Het teken ≈ duidt op een schatting.',
      'Tippe auf „Ich bin eingestiegen“. Deine Bahn bleibt im Tunnel sichtbar, solange Haltigo deine Position schätzen kann. Das Zeichen ≈ steht für eine Schätzung.',
      'After you tap “I’m on board”, your train stays visible in tunnels while Haltigo can estimate your position. The ≈ symbol means it’s an estimate.',
    ],
  'Sur les lignes qui empruntent deux fois la même rue, le bus suit mieux le bon sens du trajet.': [
    'Op lijnen die twee keer door dezelfde straat rijden, volgt de bus op de kaart beter de juiste rijrichting.',
    'Auf Linien, die zweimal durch dieselbe Straße führen, folgt der Bus auf der Karte besser der richtigen Fahrtrichtung.',
    'On lines that use the same street twice, buses follow the right direction more reliably.',
  ],
  'Quand tu reprends le guidage, la carte se centre sur ton trajet, même si tu es monté en cours de ligne.':
    [
      'Als je de begeleiding hervat, toont de kaart je rit, ook als je onderweg bent ingestapt.',
      'Wenn du die Begleitung fortsetzt, zeigt die Karte deine Fahrt, auch wenn du erst unterwegs eingestiegen bist.',
      'When you resume guidance, the map centres on your journey, even if you boarded partway along the line.',
    ],
  'À Charleroi, la rame avance plus régulièrement entre deux arrêts.': [
    'In Charleroi rijdt de metro op de kaart vlotter tussen twee haltes.',
    'In Charleroi bewegt sich die Bahn auf der Karte zwischen den Haltestellen gleichmäßiger.',
    'In Charleroi, trains move more smoothly between stops.',
  ],
  'Ta carte, à ta façon': ['Jouw kaart, jouw stijl', 'Deine Karte, dein Stil', 'Your map, your way'],
  'Dans les paramètres, choisis le thème clair, le thème sombre ou celui de ton téléphone.': [
    'Kies in de instellingen het lichte of donkere thema, of volg je telefoon.',
    'Wähle in den Einstellungen ein helles oder dunkles Design oder übernimm das deines Smartphones.',
    'In Settings, choose light mode, dark mode or your phone’s theme.',
  ],
  'Essaie un trajet dans le tutoriel, sans modifier tes favoris ni lancer de guidage.': [
    'Probeer een rit in de uitleg, zonder je favorieten te wijzigen of de begeleiding te starten.',
    'Probiere im Tutorial eine Fahrt aus, ohne deine Favoriten zu ändern oder die Navigation zu starten.',
    'Try a journey in the tutorial without changing your favourites or starting guidance.',
  ],
  'Les retards tiennent mieux compte des passages récents, même quand il manque une heure de passage.': [
    'Vertragingen houden beter rekening met recente doorkomsten, ook als er een tijd ontbreekt.',
    'Verspätungen berücksichtigen die letzten Durchfahrten besser, auch wenn eine Zeit fehlt.',
    'Delay estimates make better use of recent arrivals, even when a time is missing.',
  ],
  'Sur un écran plié, la carte et les commandes se partagent la place disponible.': [
    'Op een gevouwen scherm verdelen de kaart en de knoppen de beschikbare ruimte.',
    'Bei gefaltetem Bildschirm teilen sich Karte und Bedienelemente den verfügbaren Platz.',
    'On a folded screen, the map and controls share the available space.',
  ],
  'Les horaires et les trajets ont un fond uni pour rester lisibles sur la carte.': [
    'Vertrektijden en routes hebben een effen achtergrond en blijven leesbaar op de kaart.',
    'Abfahrten und Routen bleiben dank eines einfarbigen Hintergrunds auf der Karte gut lesbar.',
    'Timetables and journeys use a solid background to stay readable over the map.',
  ],
  'Des nouvelles de ton bus': ['Zo rijdt je bus', 'Dein Bus im Blick', 'Updates on your bus'],
  'La carte garde ton bus en vue. Fais-la glisser pour explorer les alentours, puis touche « Suivre » pour le retrouver.':
    [
      'De kaart volgt je bus. Versleep de kaart om rond te kijken en tik op ‘Volgen’ om je bus terug te vinden.',
      'Die Karte folgt deinem Bus. Verschiebe sie zum Erkunden und tippe auf „Folgen“, um deinen Bus wiederzufinden.',
      'The map keeps your bus in view. Drag to explore the area, then tap “Follow” to find it again.',
    ],
  'Avec « Trafic », repère les ralentissements. Si le réseau ne donne pas de retard, une estimation peut s’afficher à partir des passages récents.':
    [
      'Met ‘Verkeer’ zie je waar het verkeer vertraagt. Als de vervoerder geen vertraging meldt, kan je een schatting zien op basis van recente doorkomsten.',
      'Mit „Verkehr“ siehst du, wo es stockt. Meldet der Betreiber keine Verspätung, kann eine Schätzung anhand der letzten Durchfahrten erscheinen.',
      'Use Traffic to see slowdowns. When the operator hasn’t reported a delay, an estimate based on recent services may appear.',
    ],
  'Choisis l’heure et lance la recherche directement depuis la carte. Une vague t’indique que la recherche est en cours.':
    [
      'Kies het tijdstip en zoek je route meteen op de kaart. Een golfje laat zien dat het zoeken bezig is.',
      'Wähle die Uhrzeit und starte die Suche direkt auf der Karte. Eine Welle zeigt dir, dass die Suche läuft.',
      'Choose a time and search directly from the map. A moving wave shows your search is in progress.',
    ],
  'Choisis ton heure dès l’accueil et passe aux horaires ou aux favoris en glissant sur la barre du bas.':
    [
      'Kies op het beginscherm het tijdstip en veeg over de onderste balk voor de vertrektijden of je favorieten.',
      'Wähle die Uhrzeit direkt auf dem Startbildschirm und streiche über die untere Leiste, um Abfahrten oder Favoriten zu öffnen.',
      'Choose a time on the home screen and swipe along the bottom bar to open Timetables or Favourites.',
    ],
  'Ton trajet dès l’accueil': [
    'Je reis vanaf het beginscherm',
    'Deine Fahrt direkt auf der Startseite',
    'Plan from the home screen',
  ],
  'La carte suit mieux tes mouvements quand tu tournes le téléphone.': [
    'De kaart volgt je bewegingen beter als je je telefoon draait.',
    'Die Karte folgt deinen Bewegungen besser, wenn du dein Handy drehst.',
    'The map follows your movements more closely when you turn your phone.',
  ],
  'Tu peux vérifier si un message est arrivé par Bluetooth pendant que l’écran était éteint.': [
    'Je ziet of er een Bluetooth-bericht is binnengekomen terwijl je scherm uit was.',
    'Du siehst, ob bei ausgeschaltetem Bildschirm eine Bluetooth-Nachricht angekommen ist.',
    'You can check if a Bluetooth message arrived while your screen was off.',
  ],
  'Tu peux vérifier si un message Bluetooth est arrivé pendant que l’app était en arrière-plan.': [
    'Je ziet of er een Bluetooth-bericht is binnengekomen terwijl de app op de achtergrond draaide.',
    'Du siehst, ob eine Bluetooth-Nachricht angekommen ist, während die App im Hintergrund war.',
    'You can check if a Bluetooth message arrived while the app was in the background.',
  ],
  'Ouvre le panneau de la carte pour choisir ton départ, ton arrivée, l’heure et ta ligne au même endroit.':
    [
      'Open het paneel op de kaart en kies op één plek je vertrekpunt, bestemming, tijd en lijn.',
      'Öffne das Feld auf der Karte und wähle Start, Ziel, Uhrzeit und Linie an einem Ort.',
      'Open the map panel to choose your start, destination, time and line in one place.',
    ],
  'Tu peux rejoindre ta ligne à pied même si un autre arrêt est plus proche. Suis les pointillés bleus jusqu’à l’entrée.':
    [
      'Je kunt naar de lijn van je keuze wandelen, ook als er een andere halte dichterbij is. Volg de blauwe stippen naar de ingang.',
      'Du kannst zu deiner Linie laufen, auch wenn eine andere Haltestelle näher liegt. Folge den blauen Punkten bis zum Eingang.',
      'You can walk to your chosen line even if another stop is closer. Follow the blue dots to the entrance.',
    ],
  'Tester avec deux téléphones': [
    'Testen met twee telefoons',
    'Mit zwei Handys testen',
    'Test with two phones',
  ],
  'Sur les deux téléphones, active l’aide et autorise le Bluetooth. Avec Internet, choisis le même départ et touche « Je suis à bord ».':
    [
      'Schakel op beide telefoons de hulp in en sta Bluetooth toe. Kies met internet dezelfde rit en tik op ‘Ik ben ingestapt’.',
      'Aktiviere auf beiden Handys die Hilfe und erlaube Bluetooth. Wähle mit Internet dieselbe Fahrt und tippe auf „Ich bin eingestiegen“.',
      'On both phones, turn on traveller assistance and allow Bluetooth. While online, choose the same departure and tap “I’m on board”.',
    ],
  'Dans le suivi, attends « Message Bluetooth reçu » sur chaque téléphone. Coupe le Wi-Fi et les données mobiles des deux. Garde le Bluetooth activé.':
    [
      'Wacht in het ritoverzicht op ‘Bluetooth-bericht ontvangen’ op beide telefoons. Schakel dan op beide wifi en mobiele data uit. Laat Bluetooth aan.',
      'Warte in der Fahrtansicht auf beiden Handys auf „Bluetooth-Nachricht um“. Schalte dann WLAN und mobile Daten auf beiden aus. Lass Bluetooth eingeschaltet.',
      'In tracking, wait for “Bluetooth message received” on both phones. Turn off Wi-Fi and mobile data on both. Leave Bluetooth on.',
    ],
  'Note l’heure et verrouille les deux écrans une minute. Au retour, regarde sur chacun si un message a été reçu pendant cette minute.':
    [
      'Noteer de tijd en vergrendel beide schermen één minuut. Kijk daarna op beide telefoons of er in die minuut een bericht is ontvangen.',
      'Merk dir die Uhrzeit und sperre beide Bildschirme für eine Minute. Prüfe danach auf beiden Handys, ob in dieser Minute eine Nachricht eingegangen ist.',
      'Note the time and lock both screens for one minute. Then check each phone for a message received during that minute.',
    ],
  'L’heure reste visible cinq minutes, tant que le partage est actif. Elle confirme l’échange, même sans signal GPS.':
    [
      'Het tijdstip blijft vijf minuten zichtbaar zolang je deelt. Het bevestigt de uitwisseling, ook zonder gps-signaal.',
      'Die Uhrzeit bleibt während der Freigabe fünf Minuten sichtbar. Sie bestätigt den Austausch auch ohne GPS-Empfang.',
      'The time stays visible for five minutes while sharing is on. It confirms the exchange even without GPS.',
    ],
  'En attente d’un message de ce trajet…': [
    'Wachten op een bericht van deze rit…',
    'Warten auf eine Nachricht von dieser Fahrt …',
    'Waiting for a message from this journey…',
  ],
  'En chemin': ['Onderweg', 'Unterwegs', 'On the way'],
  'Du bout du doigt': ['Met één veeg', 'Mit einem Wisch', 'At your fingertips'],
  'Fais glisser ton doigt sur la barre du bas pour passer de la carte aux horaires, aux favoris ou aux transports.':
    [
      'Veeg over de balk onderaan om te wisselen tussen de kaart, de vertrektijden, je favorieten en de vervoersfilters.',
      'Wische über die Leiste unten, um zwischen Karte, Abfahrten, Favoriten und Verkehrsmitteln zu wechseln.',
      'Swipe along the bottom bar to switch between the map, timetables, favourites and transport.',
    ],
  'Les boutons M2, M3 et M4 restent en place quand tu changes de ligne.': [
    'De knoppen M2, M3 en M4 blijven op hun plek als je van lijn wisselt.',
    'Die Tasten M2, M3 und M4 bleiben beim Linienwechsel an ihrem Platz.',
    'The M2, M3 and M4 buttons stay in place when you switch lines.',
  ],
  'Dans un tunnel, les voyageurs du même trajet peuvent s’entraider entre iPhone et Android. Active l’aide avant de perdre le réseau.':
    [
      'In een tunnel kunnen reizigers op dezelfde rit elkaar helpen via iPhone en Android. Zet de hulp aan voordat je je verbinding verliest.',
      'Im Tunnel können sich Fahrgäste derselben Fahrt per iPhone und Android helfen. Aktiviere die Hilfe, solange du noch Netz hast.',
      'In tunnels, travellers on the same journey can help one another across iPhone and Android. Turn on assistance before you lose your connection.',
    ],
  'Quand tu recherches une mise à jour, tu vois la vérification en cours et son résultat.': [
    'Als je naar updates zoekt, zie je de voortgang en het resultaat.',
    'Bei der Suche nach Updates siehst du den Fortschritt und das Ergebnis.',
    'When you check for updates, you can now see the check in progress and its result.',
  ],
  'Le point bleu reste visible à l’arrêt. Si le signal faiblit, la carte te le dit.': [
    'De blauwe stip blijft zichtbaar als je stilstaat. De kaart laat je weten wanneer het signaal zwakker wordt.',
    'Der blaue Punkt bleibt auch im Stehen sichtbar. Die Karte zeigt dir, wenn das Signal schwächer wird.',
    'The blue dot stays visible when you stop. The map lets you know if the signal gets weak.',
  ],
  'Vérification en cours…': ['Bezig met controleren…', 'Prüfung läuft…', 'Checking…'],
  'Préciser ma position': ['Mijn locatie verfijnen', 'Standort präzisieren', 'Refine my location'],
  'Ta position est hors de la zone desservie.': [
    'Je bent buiten het bediende gebied.',
    'Du bist außerhalb des bedienten Gebiets.',
    'Your location is outside the service area.',
  ],
  'Position introuvable pour le moment': [
    'Locatie momenteel niet beschikbaar',
    'Standort momentan nicht verfügbar',
    'Can’t find your location right now',
  ],
  'Choisir le départ': ['Vertrekpunt kiezen', 'Start auswählen', 'Choose starting point'],
  'Choisir la destination': ['Bestemming kiezen', 'Ziel auswählen', 'Choose destination'],
  'Chercher un arrêt': ['Een halte zoeken', 'Haltestelle suchen', 'Find a stop'],
  'Plus simple en chemin': ['Makkelijker onderweg', 'Einfacher unterwegs', 'Easier on the go'],
  'Dans les paramètres, active « Aide entre voyageurs » pour ton prochain trajet. Tu peux arrêter le partage quand tu veux.':
    [
      'Schakel in de instellingen ‘Hulp van reizigers’ in voor je volgende rit. Je kunt op elk moment stoppen met delen.',
      'Aktiviere in den Einstellungen „Unterwegs einander helfen“ für deine nächste Fahrt. Du kannst die Freigabe jederzeit beenden.',
      'In Settings, turn on “Traveller assistance” for your next journey. You can stop sharing at any time.',
    ],
  'La boussole tourne plus doucement avec toi, même quand tu passes le nord.': [
    'Het kompas draait vloeiender mee, ook als je voorbij het noorden draait.',
    'Der Kompass dreht sich gleichmäßiger mit dir, auch über Norden hinweg.',
    'The compass turns more smoothly with you, even as you cross north.',
  ],
  'En bas de l’écran, passe de la carte aux horaires, aux favoris et aux filtres de transport.': [
    'Onderaan wissel je tussen de kaart, de vertrektijden, je favorieten en de vervoersfilters.',
    'Wechsle unten zwischen Karte, Fahrplan, Favoriten und Filtern für Verkehrsmittel.',
    'Use the bottom bar to switch between the map, timetables, favourites and transport filters.',
  ],
  'La carte suit le mode sombre de ton téléphone.': [
    'De kaart volgt de donkere modus van je telefoon.',
    'Die Karte passt sich dem Dunkelmodus deines Smartphones an.',
    'The map follows your phone’s dark mode.',
  ],
  Nouveautés: ['Nieuw', 'Neuigkeiten', 'What’s new'],
  'Revoir le tutoriel': ['Uitleg opnieuw bekijken', 'Anleitung wiederholen', 'Replay tutorial'],
  'Passer le tutoriel': ['Uitleg overslaan', 'Anleitung überspringen', 'Skip tutorial'],
  'Découvrir Haltigo': ['Ontdek Haltigo', 'Haltigo entdecken', 'Explore Haltigo'],
  Participer: ['Deelnemen', 'Teilnehmen', 'Take part'],
  'Le partage démarrera à bord et s’arrêtera à la descente.': [
    'Delen begint aan boord en stopt zodra je uitstapt.',
    'Die Freigabe beginnt beim Einsteigen und endet beim Aussteigen.',
    'Sharing will start when you board and stop when you get off.',
  ],
  'Le partage est facultatif. Ton GPS reste privé.': [
    'Delen is optioneel. Je gps-locatie blijft privé.',
    'Das Teilen ist freiwillig. Dein GPS-Standort bleibt privat.',
    'Sharing is optional. Your GPS location stays private.',
  ],
  'Si tu refuses le Bluetooth, le partage passe uniquement par Internet.': [
    'Zonder bluetooth deel je alleen via internet.',
    'Ohne Bluetooth wird nur über das Internet geteilt.',
    'If you decline Bluetooth, sharing uses the internet only.',
  ],
  'Message Bluetooth reçu à {0}': [
    'Bluetooth-bericht ontvangen om {0}',
    'Bluetooth-Nachricht um {0} empfangen',
    'Bluetooth message received at {0}',
  ],
  'Reçu écran éteint à {0}': [
    'Met scherm uit ontvangen om {0}',
    'Bei ausgeschaltetem Display um {0} empfangen',
    'Received with screen off at {0}',
  ],
  'Reçu en arrière-plan à {0}': [
    'Op de achtergrond ontvangen om {0}',
    'Im Hintergrund um {0} empfangen',
    'Received in the background at {0}',
  ],
  'Aide entre voyageurs': ['Hulp van reizigers', 'Unterwegs einander helfen', 'Traveller assistance'],
  'Participer au prochain trajet': [
    'Deelnemen aan de volgende rit',
    'Bei der nächsten Fahrt teilnehmen',
    'Join in on my next journey',
  ],
  'Aide et nouveautés': ['Hulp en nieuws', 'Hilfe und Neuigkeiten', 'Help and updates'],
  'Les arrêts près de toi': ['Haltes in de buurt', 'Haltestellen in der Nähe', 'Stops near you'],
  'Fais glisser le panneau vers le haut. Touche un arrêt pour voir les prochains départs. L’étoile le garde dans tes favoris.':
    [
      'Veeg het paneel omhoog. Tik op een halte om de volgende vertrekken te zien. Tik op de ster om ze te bewaren.',
      'Ziehe das Feld nach oben. Tippe auf eine Haltestelle, um die nächsten Abfahrten zu sehen. Mit dem Stern speicherst du sie als Favorit.',
      'Swipe up on the panel. Tap a stop to see the next departures. The star saves it to your favourites.',
    ],
  'Arrive à l’heure': ['Kom op tijd aan', 'Pünktlich ankommen', 'Arrive on time'],
  'Touche « Où vas-tu ? » et choisis ta destination. Avec « Arriver avant », indique ton heure d’arrivée. La marche est comprise.':
    [
      'Tik op ‘Waar ga je naartoe?’ en kies je bestemming. Stel je aankomsttijd in met ‘Aankomst vóór’. Ook de wandeltijd telt mee.',
      'Tippe auf „Wohin möchtest du?“ und wähle dein Ziel. Stelle unter „Ankunft bis“ deine Ankunftszeit ein. Der Fußweg zählt mit.',
      'Tap “Where to?” and choose your destination. Use “Arrive by” to set your arrival time. Walking time is included.',
    ],
  'Choisis ta ligne': ['Kies je lijn', 'Wähle deine Linie', 'Choose your line'],
  'Dans « Transports », choisis ton réseau et ta ligne. Sur la carte, touche un véhicule pour voir sa destination et ses prochains arrêts.':
    [
      'Kies je net en je lijn onder ‘Vervoer’. Tik op een voertuig op de kaart voor de bestemming en de volgende haltes.',
      'Wähle unter „Verkehrsmittel“ dein Netz und deine Linie. Tippe auf der Karte auf ein Fahrzeug, um Ziel und nächste Haltestellen zu sehen.',
      'In Transport, choose a network and line. Tap a vehicle on the map to see its destination and next stops.',
    ],
  'Suis ton trajet': ['Volg je reis', 'Unterwegs', 'Follow your journey'],
  'Lance le guidage et indique quand tu montes à bord. ≈ indique une estimation, ◷ un signal plus ancien. Si le signal du TEC se perd, les horaires restent disponibles.':
    [
      'Start de begeleiding en geef aan wanneer je instapt. ≈ betekent een schatting, ◷ een ouder signaal. Valt het TEC-signaal weg, dan blijft de dienstregeling beschikbaar.',
      'Starte die Führung und gib an, wann du einsteigst. ≈ steht für eine Schätzung, ◷ für ein älteres Signal. Fällt das TEC-Signal aus, bleibt der Fahrplan verfügbar.',
      'Start guidance and let us know when you get on. ≈ means an estimate and ◷ an older signal. Timetables are still available if the TEC signal drops.',
    ],
  'Touche la boussole pour tourner la carte dans le sens de ton trajet. Touche-la à nouveau pour remettre le nord en haut.':
    [
      'Tik op het kompas om de kaart met je mee te laten draaien. Tik nogmaals om het noorden weer bovenaan te zetten.',
      'Tippe auf den Kompass, um die Karte in Fahrtrichtung zu drehen. Tippe erneut, um sie nach Norden auszurichten.',
      'Tap the compass to turn the map in your direction of travel. Tap it again to put north at the top.',
    ],
  'La carte en direct': ['De livekaart', 'Die Live-Karte', 'The live map'],
  'La carte affiche les bus et trams du TEC qui ont envoyé une position récente. Les autres restent dans les horaires.':
    [
      'Op de kaart zie je TEC-bussen en -trams die onlangs hun positie doorgaven. De andere ritten vind je in de dienstregeling.',
      'Die Karte zeigt Busse und Bahnen des TEC mit aktueller Positionsmeldung. Die anderen Fahrten stehen weiter im Fahrplan.',
      'The map shows TEC buses and trams that have recently reported their position. Others remain in the timetable.',
    ],
  'Deux véhicules au même endroit ? Touche leurs numéros pour choisir celui que tu veux suivre.': [
    'Twee voertuigen op dezelfde plek? Tik op hun nummers en kies welk voertuig je wilt volgen.',
    'Zwei Fahrzeuge am selben Ort? Tippe auf ihre Nummern und wähle das Fahrzeug aus, dem du folgen möchtest.',
    'Two vehicles in the same place? Tap their numbers to choose which to follow.',
  ],
  'Les arrêts sont plus faciles à repérer et tu peux faire défiler les panneaux jusqu’en bas.': [
    'Haltes zijn duidelijker herkenbaar en je kunt nu helemaal naar beneden scrollen.',
    'Haltestellen sind leichter zu erkennen und du kannst bis zum Ende der Listen scrollen.',
    'Stops are easier to spot and you can scroll panels all the way down.',
  ],
  'Tu peux revoir le tutoriel à tout moment dans les paramètres.': [
    'Je kunt de uitleg altijd opnieuw bekijken in de instellingen.',
    'Du kannst die Anleitung jederzeit in den Einstellungen erneut öffnen.',
    'You can replay the tutorial at any time in Settings.',
  ],
  'La carte et les arrêts': ['Kaart en haltes', 'Karte und Haltestellen', 'Map and stops'],
  'Retrouve les départs de la SNCB, du TEC, de la STIB et de De Lijn dans une seule appli.': [
    'Je vindt de vertrekken van NMBS, TEC, MIVB en De Lijn in één app.',
    'In einer App findest du die Abfahrten von SNCB, TEC, STIB und De Lijn.',
    'Find SNCB, TEC, STIB and De Lijn departures in one app.',
  ],
  'Départ estimé': ['Geschat vertrek', 'Geschätzte Abfahrt', 'Estimated departure'],
  'Les favoris et les réglages restent sur ton téléphone. Pour calculer un trajet, Haltigo reçoit les points de départ et d’arrivée. La carte et certains itinéraires à pied utilisent Google Maps.':
    [
      'Je favorieten en instellingen blijven op je telefoon. Om je reis te plannen ontvangt Haltigo de vertrek- en aankomstpunten. De kaart en sommige wandelroutes gebruiken Google Maps.',
      'Favoriten und Einstellungen bleiben auf deinem Telefon. Für die Routenberechnung erhält Haltigo Start und Ziel. Die Karte und einige Fußwege nutzen Google Maps.',
      'Favourites and settings stay on your phone. To plan a journey, Haltigo receives your starting point and destination. The map and some walking routes use Google Maps.',
    ],
  'Arrêter le suivi ?': ['Volgen stoppen?', 'Begleitung beenden?', 'Stop tracking?'],
  'Attendre à l’arrêt': ['Aan de halte wachten', 'An der Haltestelle warten', 'Wait at the stop'],
  'Autoriser l’installation': ['Installatie toestaan', 'Installation erlauben', 'Allow installation'],
  'Capteurs du téléphone': ['Telefoonsensoren', 'Telefonsensoren', 'Phone sensors'],
  'Choisis une heure à venir.': [
    'Kies een tijdstip in de toekomst.',
    'Wähle eine Uhrzeit in der Zukunft.',
    'Choose a time in the future.',
  ],
  Confidentialité: ['Privacy', 'Datenschutz', 'Privacy'],
  'Je ne suis pas à bord': ['Ik ben niet ingestapt', 'Ich bin nicht eingestiegen', 'I’m not on board'],
  'Partir maintenant': ['Nu vertrekken', 'Jetzt abfahren', 'Leave now'],
  'Visite 3D': ['3D-verkenning', '3D-Rundgang', '3D tour'],
  Réseau: ['Vervoerder', 'Netz', 'Network'],
  Agrandir: ['Vergroten', 'Vergrößern', 'Expand'],
  Itinéraires: ['Routes', 'Verbindungen', 'Routes'],
  'Aide à reconnaître la marche et la montée à bord.': [
    'Helpt bij het herkennen van wandelen en instappen.',
    'Hilft, Fußwege und das Einsteigen zu erkennen.',
    'Helps tell when you’re walking or boarding.',
  ],
  Autorisations: ['Machtigingen', 'Berechtigungen', 'Permissions'],
  'Comment ça marche': ['Zo werkt het', 'So funktioniert es', 'How it works'],
  'Détection des déplacements': ['Bewegingsdetectie', 'Bewegungserkennung', 'Motion detection'],
  Sélectionné: ['Geselecteerd', 'Ausgewählt', 'Selected'],
  'Horaires indisponibles': [
    'Dienstregeling niet beschikbaar',
    'Fahrplan nicht verfügbar',
    'Timetables unavailable',
  ],
  'Activer les notifications': [
    'Meldingen inschakelen',
    'Mitteilungen aktivieren',
    'Enable notifications',
  ],
  'Actualisation en attente': [
    'Wachten op een update',
    'Aktualisierung ausstehend',
    'Waiting for an update',
  ],
  'Aider les voyageurs de cette rame': [
    'Reizigers op deze rit helpen',
    'Mitreisenden auf dieser Fahrt helfen',
    'Help others on this train',
  ],
  'Ajoute un arrêt à tes favoris avec l’étoile.': [
    'Voeg een halte toe aan je favorieten met de ster.',
    'Füge eine Haltestelle mit dem Stern zu deinen Favoriten hinzu.',
    'Tap the star to add a stop to your favourites.',
  ],
  Appliquer: ['Toepassen', 'Anwenden', 'Apply'],
  'Arrivée à confirmer': [
    'Aankomst nog niet bevestigd',
    'Ankunft noch unbestätigt',
    'Arrival to be confirmed',
  ],
  'Arrêter le suivi': ['Volgen stoppen', 'Verfolgung beenden', 'Stop tracking'],
  'Aucun arrêt à proximité': [
    'Geen haltes in de buurt',
    'Keine Haltestellen in der Nähe',
    'No nearby stops',
  ],
  'Aucun départ pour cette sélection.': [
    'Geen vertrek voor deze keuze.',
    'Keine Abfahrten für diese Auswahl.',
    'No departures for this selection.',
  ],
  'Aucun résultat': ['Geen resultaten', 'Keine Ergebnisse', 'No results'],
  'Aucun trajet pour cette sélection.': [
    'Geen rit gevonden voor deze keuze.',
    'Keine Verbindung für diese Auswahl.',
    'No journeys for this selection.',
  ],
  'Autres arrêts': ['Andere haltes', 'Weitere Haltestellen', 'Other stops'],
  'Bâtiments 3D': ['3D-gebouwen', '3D-Gebäude', '3D buildings'],
  'Choisir cette ligne': ['Deze lijn kiezen', 'Diese Linie wählen', 'Select this line'],
  'Choisir une ligne': ['Kies een lijn', 'Linie wählen', 'Choose a line'],
  'Choisis le départ et l’arrivée.': [
    'Kies je vertrekpunt en bestemming.',
    'Wähle Start und Ziel.',
    'Choose a starting point and destination.',
  ],
  'Choisis ta destination, ton réseau et l’heure à laquelle tu veux arriver.': [
    'Kies je bestemming, je vervoerder en je gewenste aankomsttijd.',
    'Wähle dein Ziel, das Verkehrsnetz und deine gewünschte Ankunftszeit.',
    'Choose your destination, network and arrival time.',
  ],
  'Commence la marche puis indique quand tu montes à bord.': [
    'Start de wandelroute en geef daarna aan wanneer je instapt.',
    'Starte den Fußweg und gib anschließend an, wann du einsteigst.',
    'Start walking, then let us know when you get on.',
  ],
  Correspondance: ['Overstap', 'Umstieg', 'Connection'],
  'Course terminée': ['Rit beëindigd', 'Fahrt beendet', 'Service ended'],
  'Descendre à {0}': ['Uitstappen bij {0}', 'Ausstieg an der Haltestelle {0}', 'Get off at {0}'],
  'D’ici': ['Vanaf hier', 'Von hier', 'From here'],
  'En direct ou estimé': ['Live of geschat', 'Live oder geschätzt', 'Live or estimated'],
  'Estimation des voyageurs': [
    'Schatting van reizigers',
    'Schätzung von Mitreisenden',
    'Traveller estimate',
  ],
  'Explore la carte': ['Verken de kaart', 'Erkunde die Karte', 'Explore the map'],
  Favoris: ['Favorieten', 'Favoriten', 'Favourites'],
  'Guidage vocal': ['Spraakbegeleiding', 'Sprachführung', 'Voice guidance'],
  'Horaires prévus uniquement': ['Alleen geplande tijden', 'Nur Fahrplanzeiten', 'Scheduled times only'],
  'Hors itinéraire': ['Buiten de route', 'Abseits der Route', 'Off route'],
  Inverser: ['Omwisselen', 'Tauschen', 'Swap'],
  'Itinéraire à pied en version bêta. Certains trottoirs et chemins peuvent manquer.': [
    'Wandelroute in bèta. Sommige voetpaden en trottoirs ontbreken mogelijk.',
    'Fußweg in der Betaversion. Manche Gehwege und Pfade können fehlen.',
    'Walking directions are in beta. Some pavements and paths may be missing.',
  ],
  'Je descends': ['Ik stap uit', 'Ich steige aus', 'I’m getting off'],
  'La carte s’ouvrira ici. Tu peux modifier ce choix dans les paramètres.': [
    'De kaart opent hier. Je kunt dit wijzigen in de instellingen.',
    'Hier öffnet sich die Karte. Du kannst die Auswahl in den Einstellungen ändern.',
    'The map will open here. You can change this in Settings.',
  ],
  'Le partage entre voyageurs est facultatif. Il s’arrête à la fin de chaque trajet.': [
    'Delen met reizigers is vrijwillig en stopt na elke rit.',
    'Das Teilen mit Mitreisenden ist freiwillig und endet nach jeder Fahrt.',
    'Sharing with other travellers is optional. It stops at the end of each journey.',
  ],
  'Les horaires ont changé. Relance la recherche.': [
    'De dienstregeling is gewijzigd. Zoek opnieuw.',
    'Der Fahrplan hat sich geändert. Suche erneut.',
    'Times have changed. Search again.',
  ],
  'Localisation activée': ['Locatie ingeschakeld', 'Standort aktiviert', 'Location enabled'],
  'Notifications activées': [
    'Meldingen ingeschakeld',
    'Mitteilungen aktiviert',
    'Notifications enabled',
  ],
  'Notifications à chaque arrêt': [
    'Meldingen bij elke halte',
    'Mitteilung an jeder Haltestelle',
    'Notifications at every stop',
  ],
  'Numéro de ligne': ['Lijnnummer', 'Liniennummer', 'Line number'],
  'Orienter au nord': ['Naar het noorden richten', 'Nach Norden ausrichten', 'Face north'],
  'Ouvrir la carte': ['Open de kaart', 'Karte öffnen', 'Open map'],
  'Partage en attente de connexion': [
    'Wachten op verbinding om te delen',
    'Teilen wartet auf Verbindung',
    'Waiting for a connection to share',
  ],
  'Pendant ce trajet, partage uniquement ta progression entre les arrêts, sans nom ni coordonnées GPS.':
    [
      'Deel tijdens deze rit alleen je voortgang tussen haltes, zonder naam of gps-coördinaten.',
      'Teile auf dieser Fahrt nur deinen Fortschritt zwischen Haltestellen, ohne Namen oder GPS-Koordinaten.',
      'For this journey, share only your progress between stops, without your name or GPS coordinates.',
    ],
  'Position GPS': ['Gps-positie', 'GPS-Position', 'GPS position'],
  'Prépare ton trajet': ['Plan je rit', 'Plane deine Fahrt', 'Plan your journey'],
  Recalculer: ['Herberekenen', 'Neu berechnen', 'Recalculate'],
  'Recherche indisponible': ['Zoeken niet beschikbaar', 'Suche nicht verfügbar', 'Search unavailable'],
  'Repère les arrêts proches et suis le trajet, même écran verrouillé.': [
    'Ontdek haltes in de buurt en volg je rit, ook als je scherm vergrendeld is.',
    'Finde Haltestellen in der Nähe und verfolge deine Fahrt auch bei gesperrtem Bildschirm.',
    'Find nearby stops and follow your journey, even with your screen locked.',
  ],
  'Sans position récente, les véhicules avancent d’après les horaires.': [
    'Zonder recente locatie bewegen voertuigen op basis van de dienstregeling.',
    'Ohne aktuelle Position bewegen sich Fahrzeuge nach Fahrplan.',
    'Without a recent position, vehicles move according to the timetable.',
  ],
  'Suis le trajet': ['Volg je rit', 'Verfolge die Fahrt', 'Follow the journey'],
  Suivant: ['Volgende', 'Weiter', 'Next'],
  Terminer: ['Afronden', 'Beenden', 'Finish'],
  'Tes transports en Belgique': [
    'Je openbaar vervoer in België',
    'Dein Nah- und Fernverkehr in Belgien',
    'Your transport in Belgium',
  ],
  'Touche une ligne, un véhicule ou un arrêt pour voir les horaires.': [
    'Tik op een lijn, voertuig of halte voor de dienstregeling.',
    'Tippe auf eine Linie, ein Fahrzeug oder eine Haltestelle, um die Fahrzeiten zu sehen.',
    'Tap a line, vehicle or stop to see times.',
  ],
  'Tout est facultatif. Tu peux changer d’avis dans les paramètres.': [
    'Alles is optioneel. Je kunt dit later wijzigen in de instellingen.',
    'Alles ist freiwillig. Du kannst deine Auswahl in den Einstellungen ändern.',
    'All permissions are optional. You can change your mind in Settings.',
  ],
  'Trajets proposés': ['Voorgestelde ritten', 'Vorgeschlagene Verbindungen', 'Suggested journeys'],
  'Tu es arrivé à {0}': [
    'Je bent aangekomen bij {0}',
    'Du bist bei {0} angekommen',
    'You’ve arrived at {0}',
  ],
  'Un rappel à chaque arrêt pendant le trajet que tu démarres.': [
    'Een herinnering bij elke halte tijdens je rit.',
    'Eine Erinnerung an jeder Haltestelle während deiner Fahrt.',
    'A reminder at each stop during the journey you start.',
  ],
  'Vers ici': ['Naar hier', 'Hierhin', 'To here'],
  'Ville de départ': ['Startstad', 'Startstadt', 'Starting city'],
  'Vitesse de marche': ['Wandelsnelheid', 'Gehgeschwindigkeit', 'Walking speed'],
  'Voir ma correspondance': ['Mijn overstap bekijken', 'Meinen Anschluss ansehen', 'View my connection'],
  'Véhicules 3D': ['3D-voertuigen', '3D-Fahrzeuge', '3D vehicles'],
  'Ouvre Haltigo Maps et autorise la localisation pour démarrer.': [
    'Open Haltigo Maps en geef toegang tot je locatie om te starten.',
    'Öffne Haltigo Maps und erlaube den Standortzugriff zum Starten.',
    'Open Haltigo Maps and allow location access to start.',
  ],
  accéléromètre: ['versnellingsmeter', 'Beschleunigungssensor', 'accelerometer'],
  'Installe une voix française hors connexion dans Android.': [
    'Installeer in Android een Nederlandse stem voor offlinegebruik.',
    'Installiere unter Android eine deutsche Offline-Stimme.',
    'Install an offline English voice in Android.',
  ],
  'Carte indisponible': ['Kaart niet beschikbaar', 'Karte nicht verfügbar', 'Map unavailable'],
  'Rouvre la carte ou actualise Android System WebView. Le suivi en cours reste actif.': [
    'Open de kaart opnieuw of werk Android System WebView bij. De ritbegeleiding blijft actief.',
    'Öffne die Karte erneut oder aktualisiere Android System WebView. Die laufende Begleitung bleibt aktiv.',
    'Reopen the map or update Android System WebView. Your current tracking session is still active.',
  ],
  'Horaires en cours d’actualisation. Réessaie dans un instant.': [
    'De dienstregeling wordt bijgewerkt. Probeer het zo opnieuw.',
    'Fahrplan wird aktualisiert. Versuche es gleich noch einmal.',
    'Updating timetables. Try again in a moment.',
  ],
  'Un trajet est déjà en cours. Termine-le avant d’en démarrer un autre.': [
    'Je volgt al een reis. Beëindig die voor je een andere start.',
    'Eine Fahrt läuft bereits. Beende sie, bevor du eine neue startest.',
    'A journey is already in progress. Finish it before starting another.',
  ],
  'Lance le suivi dans l’heure avant le départ et vérifie que le tram circule.': [
    'Start de begeleiding in het uur voor vertrek en controleer of de tram rijdt.',
    'Starte die Begleitung frühestens eine Stunde vor Abfahrt und prüfe, ob die Tram fährt.',
    'Start tracking in the hour before departure and check that the tram is running.',
  ],
  'Cette option n’est pas disponible sur ce téléphone.': [
    'Deze optie is niet beschikbaar op deze telefoon.',
    'Diese Option ist auf diesem Telefon nicht verfügbar.',
    'This option isn’t available on this phone.',
  ],
  'Autoriser la localisation': ['Locatie toestaan', 'Standortzugriff erlauben', 'Allow location access'],
  'Le suivi actif utilise la position pendant le trajet. Tu peux toujours consulter les horaires sans autorisation.':
    [
      'De begeleiding gebruikt je locatie tijdens je reis. De dienstregeling kun je ook zonder toestemming raadplegen.',
      'Die Begleitung nutzt während der Fahrt deinen Standort. Fahrpläne kannst du auch ohne Standortfreigabe ansehen.',
      'Tracking uses your location during the journey. You can still check timetables without granting permission.',
    ],
  Réglages: ['Instellingen', 'Einstellungen', 'Settings'],
  'Plus tard': ['Later', 'Später', 'Later'],
  'Localisation désactivée': ['Locatie uitgeschakeld', 'Ortung ausgeschaltet', 'Location off'],
  'Active la localisation du téléphone puis redémarre le suivi.': [
    'Schakel locatie in op je telefoon en start de begeleiding opnieuw.',
    'Aktiviere die Standortbestimmung und starte die Begleitung erneut.',
    'Turn on location on your phone, then restart tracking.',
  ],
  'Ouvrir les réglages': ['Instellingen openen', 'Einstellungen öffnen', 'Open settings'],
  'Notifications désactivées. Tu peux suivre le trajet dans l’application.': [
    'Meldingen staan uit. Je kunt je rit in de app volgen.',
    'Benachrichtigungen sind ausgeschaltet. Du kannst die Fahrt in der App verfolgen.',
    'Notifications are off. You can follow the journey in the app.',
  ],
  'Démarrage impossible. Vérifie la localisation et le départ.': [
    'Starten lukt niet. Controleer je locatie en vertrek.',
    'Start nicht möglich. Prüfe Standort und Abfahrt.',
    'Couldn’t start. Check your location settings and departure.',
  ],
  'Position du téléphone': ['Locatie van je telefoon', 'Telefonstandort', 'Phone location'],
  'Estimation avec les capteurs': [
    'Schatting met sensoren',
    'Schätzung mit Sensoren',
    'Sensor estimate',
  ],
  'En attente de localisation': ['Wachten op locatie', 'Warten auf Standort', 'Waiting for location'],
  'Dernière position connue': [
    'Laatst bekende locatie',
    'Letzter bekannter Standort',
    'Last known location',
  ],
  'Fin du trajet Haltigo Maps': [
    'Einde van je reis met Haltigo Maps',
    'Ende der Fahrt mit Haltigo Maps',
    'End of Haltigo Maps journey',
  ],
  'Montée détectée · {0}': [
    'Instappen gedetecteerd · {0}',
    'Einstieg erkannt · {0}',
    'Boarding detected · {0}',
  ],
  'ta destination': ['je bestemming', 'deinem Ziel', 'your destination'],
  'Hors de l’itinéraire': ['Buiten de route', 'Abseits der Route', 'Off route'],
  'Marche vers {0}': ['Wandel naar {0}', 'Gehe zu {0}', 'Walk to {0}'],
  'Ouvre la carte pour recalculer': [
    'Open de kaart voor een nieuwe route',
    'Öffne die Karte für eine neue Route',
    'Open the map to recalculate',
  ],
  'Guidage en pause · position imprécise': [
    'Begeleiding gepauzeerd · onnauwkeurige locatie',
    'Führung pausiert · ungenauer Standort',
    'Guidance paused · low location accuracy',
  ],
  'Dans {0} · {1} à pied': ['Over {0} · {1} te voet', 'In {0} · {1} zu Fuß', 'In {0} · {1} walk'],
  'Je suis arrivé': ['Ik ben aangekomen', 'Ich bin angekommen', 'I’ve arrived'],
  'Je suis à la station': ['Ik ben aan de halte', 'Ich bin an der Haltestelle', 'I’m at the station'],
  'Trajet supprimé': ['Rit afgeschaft', 'Fahrt entfällt', 'Journey cancelled'],
  'À quai': ['Aan het perron', 'Am Bahnsteig', 'At the platform'],
  'Départ prévu à {0}': [
    'Gepland vertrek om {0}',
    'Geplante Abfahrt um {0}',
    'Expected departure at {0}',
  ],
  'Départ imminent': ['Vertrek zo meteen', 'Abfahrt in Kürze', 'Leaving shortly'],
  'Départ dans {0}': ['Vertrek over {0}', 'Abfahrt in {0}', 'Leaves in {0}'],
  '{0} · vers {1}': ['{0} · richting {1}', '{0} · Richtung {1}', '{0} · towards {1}'],
  'Changer de tram': ['Overstappen', 'Tram wechseln', 'Change trams'],
  'Continuer à pied': ['Te voet verdergaan', 'Zu Fuß weiter', 'Continue on foot'],
  'Terminer le trajet': ['Reis beëindigen', 'Fahrt beenden', 'End journey'],
  Après: ['Na', 'Nach', 'After'],
  'Prochain arrêt · {0}': ['Volgende halte · {0}', 'Nächste Haltestelle · {0}', 'Next stop · {0}'],
  'Descends ici · {0}': ['Stap hier uit · {0}', 'Hier aussteigen · {0}', 'Get off here · {0}'],
  'Prépare-toi à descendre': [
    'Maak je klaar om uit te stappen',
    'Zum Aussteigen bereit machen',
    'Get ready to get off',
  ],
  'Prochain arrêt · {0}{1}': [
    'Volgende halte · {0}{1}',
    'Nächste Haltestelle · {0}{1}',
    'Next stop · {0}{1}',
  ],
  'Vérifie ta position': ['Controleer je locatie', 'Prüfe deinen Standort', 'Check your location'],
  'Arrivée prévue · {0}': [
    'Verwachte aankomst · {0}',
    'Erwartete Ankunft · {0}',
    'Expected arrival · {0}',
  ],
  'Descends à {0}': ['Stap uit bij {0}', 'Bei {0} aussteigen', 'Get off at {0}'],
  'La position s’éloigne de la ligne': [
    'Je beweegt weg van de lijn',
    'Du entfernst dich von der Linie',
    'You’re moving away from the line',
  ],
  'Puis {0} · {1}': ['Daarna {0} · {1}', 'Dann {0} · {1}', 'Then {0} · {1}'],
  'Fin du guidage': ['Einde van de begeleiding', 'Ende der Führung', 'End of guidance'],
  'Vérifie si tu peux prendre le départ suivant.': [
    'Kijk of je de volgende rit kunt nemen.',
    'Prüfe, ob du die nächste Verbindung nehmen kannst.',
    'Check if you can catch the next departure.',
  ],
  'Les notifications sont désactivées.': [
    'Meldingen zijn uitgeschakeld.',
    'Benachrichtigungen sind deaktiviert.',
    'Notifications are off.',
  ],
  'Le canal de suivi est désactivé.': [
    'Het meldingskanaal voor ritbegeleiding staat uit.',
    'Der Benachrichtigungskanal für die Fahrt ist deaktiviert.',
    'The tracking channel is off.',
  ],
  'Notification de trajet classique · Android 16 requis pour les mises à jour en direct.': [
    'Gewone ritmelding · voor live-updates is Android 16 nodig.',
    'Klassische Fahrtbenachrichtigung · Live-Updates erfordern Android 16.',
    'Standard journey notification · Live Updates require Android 16.',
  ],
  'Mise en avant non autorisée. Ouvre les paramètres de notification.': [
    'Uitgelichte meldingen niet toegestaan. Open de meldingsinstellingen.',
    'Hervorhebung nicht erlaubt. Öffne die Benachrichtigungseinstellungen.',
    'Live Updates not allowed. Open notification settings.',
  ],
  'Mise en avant autorisée. Vérification pendant le trajet.': [
    'Uitgelichte meldingen toegestaan. Controle tijdens de reis.',
    'Hervorhebung erlaubt. Prüfung während der Fahrt.',
    'Live Updates allowed. Availability is checked during your journey.',
  ],
  'Android a mis en avant la notification de ce trajet.': [
    'Android heeft de melding van deze reis uitgelicht.',
    'Android hat die Benachrichtigung für diese Fahrt hervorgehoben.',
    'Android is showing a Live Update for this journey.',
  ],
  'Android affiche actuellement la notification classique.': [
    'Android toont momenteel de gewone melding.',
    'Android zeigt derzeit die klassische Benachrichtigung.',
    'Android is currently showing the standard notification.',
  ],
  'Mise en avant gérée par ton téléphone.': [
    'Je telefoon beheert uitgelichte meldingen.',
    'Dein Telefon verwaltet die Hervorhebung.',
    'Your phone manages Live Updates.',
  ],
  'Suivi du trajet': ['Ritbegeleiding', 'Fahrtbegleitung', 'Journey tracking'],
  'Progression et prochain arrêt pendant le guidage': [
    'Voortgang en volgende halte tijdens de begeleiding',
    'Verlauf und nächste Haltestelle während der Führung',
    'Progress and next stop during guidance',
  ],
  'Passage à chaque arrêt': ['Melding aan elke halte', 'Hinweis an jeder Haltestelle', 'Every stop'],
  'Descente et correspondance': [
    'Uitstappen en overstappen',
    'Ausstieg und Umstieg',
    'Getting off and connections',
  ],
  Arrêter: ['Stoppen', 'Beenden', 'Stop'],
  'Trajet à pied': ['Wandelroute', 'Fußweg', 'Walking route'],
  'Les mises à jour sont réservées à la version officielle de Haltigo Maps.': [
    'Updates zijn alleen beschikbaar in de officiële versie van Haltigo Maps.',
    'Updates sind nur für die offizielle Version von Haltigo Maps verfügbar.',
    'Updates are only available for the official version of Haltigo Maps.',
  ],
  'Le fichier n’est plus disponible. Télécharge-le à nouveau.': [
    'Bestand niet meer beschikbaar. Download het opnieuw.',
    'Datei nicht mehr verfügbar. Lade sie erneut herunter.',
    'The file is no longer available. Download it again.',
  ],
  'Vérification indisponible. Vérifie ta connexion et réessaie.': [
    'Controle niet beschikbaar. Controleer je verbinding en probeer het opnieuw.',
    'Prüfung nicht verfügbar. Prüfe deine Verbindung und versuche es erneut.',
    'Can’t check for updates. Check your connection and try again.',
  ],
  'Tu utilises la dernière version.': [
    'Je gebruikt de nieuwste versie.',
    'Du verwendest die neueste Version.',
    'You’re using the latest version.',
  ],
  'Téléchargement interrompu. Vérifie ta connexion et l’espace disponible.': [
    'Download onderbroken. Controleer je verbinding en de vrije ruimte.',
    'Download unterbrochen. Prüfe deine Verbindung und den freien Speicherplatz.',
    'Download interrupted. Check your connection and available space.',
  ],
  'Le fichier reçu n’a pas pu être vérifié. Télécharge-le à nouveau.': [
    'Het ontvangen bestand kon niet worden gecontroleerd. Download het opnieuw.',
    'Die empfangene Datei konnte nicht überprüft werden. Lade sie erneut herunter.',
    'Couldn’t verify the file. Download it again.',
  ],
  'Téléchargement annulé.': ['Download geannuleerd.', 'Download abgebrochen.', 'Download cancelled.'],
  'Le fichier est absent ou invalide. Télécharge-le à nouveau.': [
    'Het bestand ontbreekt of is ongeldig. Download het opnieuw.',
    'Die Datei fehlt oder ist ungültig. Lade sie erneut herunter.',
    'The file is missing or invalid. Download it again.',
  ],
  'L’installateur Android est indisponible sur ce téléphone.': [
    'Het Android-installatieprogramma is niet beschikbaar op deze telefoon.',
    'Das Android-Installationsprogramm ist auf diesem Telefon nicht verfügbar.',
    'The Android installer isn’t available on this phone.',
  ],
  'Actualise Android System WebView pour le suivi écran verrouillé.': [
    'Werk Android System WebView bij voor begeleiding met vergrendeld scherm.',
    'Aktualisiere Android System WebView für die Begleitung bei gesperrtem Bildschirm.',
    'Update Android System WebView for lock screen tracking.',
  ],
  'Le plan d’accès est indisponible. Tes horaires restent accessibles.': [
    'Het toegangsplan is niet beschikbaar. De dienstregeling blijft beschikbaar.',
    'Der Zugangsplan ist nicht verfügbar. Die Fahrpläne bleiben zugänglich.',
    'The access map is unavailable. You can still check timetables.',
  ],
  'Correspondance · {0}': ['Overstap · {0}', 'Umstieg · {0}', 'Connection · {0}'],
  'Direction {0}': ['Richting {0}', 'Richtung {0}', 'Towards {0}'],
  'Rejoins {0}': ['Ga naar {0}', 'Gehe zu {0}', 'Head to {0}'],
  'Perturbation · {0}': ['Storing · {0}', 'Störung · {0}', 'Disruption · {0}'],
  '{0} arrêt restant': ['Nog {0} halte', 'Noch {0} Haltestelle', '{0} stop left'],
  '{0} arrêts restants': ['Nog {0} haltes', 'Noch {0} Haltestellen', '{0} stops left'],
} as const
// Keep navigation phrases in sync with the Android sources. A newly
// introduced message without all translations must fail the build.
const keys = new Set<string>()
for (const file of new Bun.Glob('android/app/src/main/java/**/*.kt').scanSync('.')) {
  const code = await Bun.file(file).text()
  for (const match of code.matchAll(/\b(?:tr|localized)\(\s*"([^"]+)"/g)) keys.add(match[1])
}
export const nativeMessages: Record<string, readonly [string, string, string]> = {
  ...messages,
  ...native,
}
for (const key of [...keys].sort()) {
  const pair = native[key as keyof typeof native] ?? messages[key as keyof typeof messages]
  if (!pair?.[0] || !pair[1] || !pair[2])
    throw new Error('Missing Dutch, German or English guidance for ' + key)
  nativeMessages[key] = pair
}
