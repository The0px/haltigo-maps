import { messages } from '../../shared/messages'

// The native screens and the background service read the same catalogue.
// Keep shared labels in the main catalogue.
const native = {
  '{0} h {1}': ['{0} u {1}', '{0}:{1} Std.'],
  'L’étoile garde cet arrêt dans tes favoris.': [
    'Met de ster bewaar je deze halte.',
    'Der Stern speichert die Haltestelle.',
  ],
  'Essaie « Arriver avant ». La marche est comprise.': [
    'Probeer ‘Aankomst vóór’. De wandeltijd telt mee.',
    'Probiere „Ankunft bis“. Der Fußweg zählt mit.',
  ],
  'Touche M2 pour voir cette ligne seule.': [
    'Tik op M2 om alleen die lijn te zien.',
    'Tippe auf M2, um nur diese Linie zu sehen.',
  ],
  'Monte et suis les arrêts.': ['Stap in en volg de haltes.', 'Einsteigen und Halte verfolgen.'],
  Apparence: ['Uiterlijk', 'Darstellung'],
  Thème: ['Thema', 'Design'],
  Système: ['Systeem', 'System'],
  Clair: ['Licht', 'Hell'],
  Sombre: ['Donker', 'Dunkel'],
  'Étape {0} sur {1}': ['Stap {0} van {1}', 'Schritt {0} von {1}'],
  'Exemple à Charleroi': ['Voorbeeld in Charleroi', 'Beispiel in Charleroi'],
  'Ajouté aux favoris': ['Toegevoegd aan favorieten', 'Zu Favoriten hinzugefügt'],
  'Arrivée à {0}': ['Aankomst om {0}', 'Ankunft um {0}'],
  'Ligne {0} sélectionnée': ['Lijn {0} geselecteerd', 'Linie {0} ausgewählt'],
  'Choisis ton heure d’arrivée': ['Kies je aankomsttijd', 'Wähle deine Ankunftszeit'],
  'Touche un arrêt pour voir les départs. Essaie l’étoile pour le retrouver dans Favoris.': [
    'Tik op een halte om te zien wat er vertrekt. Probeer het sterretje om de halte bij je favorieten te zetten.',
    'Tippe auf eine Haltestelle für die Abfahrten. Mit dem Stern findest du sie unter Favoriten wieder.',
  ],
  'Renseigne ton départ et ta destination. Touche « Arriver avant » pour fixer l’heure. La marche est comprise.':
    [
      'Vul je vertrekpunt en bestemming in. Tik op ‘Aankomst vóór’ om een tijd te kiezen. De wandeltijd telt mee.',
      'Gib Start und Ziel ein. Tippe auf „Ankunft bis“, um die Uhrzeit zu wählen. Der Fußweg ist eingerechnet.',
    ],
  'Dans « Transports », choisis ton réseau et ton mode de transport. Essaie le M2 pour ne voir que cette ligne.':
    [
      'Kies je vervoerder en vervoermiddel bij ‘Vervoer’. Probeer M2 om alleen die lijn te zien.',
      'Wähle unter „Verkehrsmittel“ das Netz und das Verkehrsmittel aus. Tippe auf M2, um nur diese Linie zu sehen.',
    ],
  'Touche un véhicule sur la carte. Quand tu montes, touche « Je suis à bord » pour suivre les arrêts. Le signe ≈ indique une estimation.':
    [
      'Tik op een voertuig op de kaart. Tik bij het instappen op ‘Ik ben ingestapt’ om de haltes te volgen. ≈ betekent dat het om een schatting gaat.',
      'Tippe auf ein Fahrzeug auf der Karte. Tippe beim Einsteigen auf „Ich bin eingestiegen“, um den Haltestellen zu folgen. ≈ steht für eine Schätzung.',
    ],
  'Garde ta rame en vue': ['Houd je metro in beeld', 'Deine Bahn im Blick'],
  'Après « Je suis à bord », ta rame reste visible dans le tunnel tant que Haltigo peut estimer ta position. Le signe ≈ indique une estimation.':
    [
      'Tik op ‘Ik ben ingestapt’ om je metro ook in de tunnel te zien zolang Haltigo je positie kan schatten. Het teken ≈ duidt op een schatting.',
      'Tippe auf „Ich bin eingestiegen“. Deine Bahn bleibt im Tunnel sichtbar, solange Haltigo deine Position schätzen kann. Das Zeichen ≈ steht für eine Schätzung.',
    ],
  'Sur les lignes qui empruntent deux fois la même rue, le bus suit mieux le bon sens du trajet.': [
    'Op lijnen die twee keer door dezelfde straat rijden, volgt de bus op de kaart beter de juiste rijrichting.',
    'Auf Linien, die zweimal durch dieselbe Straße führen, folgt der Bus auf der Karte besser der richtigen Fahrtrichtung.',
  ],
  'Quand tu reprends le guidage, la carte se centre sur ton trajet, même si tu es monté en cours de ligne.':
    [
      'Als je de begeleiding hervat, toont de kaart je rit, ook als je onderweg bent ingestapt.',
      'Wenn du die Begleitung fortsetzt, zeigt die Karte deine Fahrt, auch wenn du erst unterwegs eingestiegen bist.',
    ],
  'À Charleroi, la rame avance plus régulièrement entre deux arrêts.': [
    'In Charleroi rijdt de metro op de kaart vlotter tussen twee haltes.',
    'In Charleroi bewegt sich die Bahn auf der Karte zwischen den Haltestellen gleichmäßiger.',
  ],
  'Ta carte, à ta façon': ['Jouw kaart, jouw stijl', 'Deine Karte, dein Stil'],
  'Dans les paramètres, choisis le thème clair, le thème sombre ou celui de ton téléphone.': [
    'Kies in de instellingen het lichte of donkere thema, of volg je telefoon.',
    'Wähle in den Einstellungen ein helles oder dunkles Design oder übernimm das deines Smartphones.',
  ],
  'Essaie un trajet dans le tutoriel, sans modifier tes favoris ni lancer de guidage.': [
    'Probeer een rit in de uitleg, zonder je favorieten te wijzigen of de begeleiding te starten.',
    'Probiere im Tutorial eine Fahrt aus, ohne deine Favoriten zu ändern oder die Navigation zu starten.',
  ],
  'Les retards tiennent mieux compte des passages récents, même quand il manque une heure de passage.': [
    'Vertragingen houden beter rekening met recente doorkomsten, ook als er een tijd ontbreekt.',
    'Verspätungen berücksichtigen die letzten Durchfahrten besser, auch wenn eine Zeit fehlt.',
  ],
  'Sur un écran plié, la carte et les commandes se partagent la place disponible.': [
    'Op een gevouwen scherm verdelen de kaart en de knoppen de beschikbare ruimte.',
    'Bei gefaltetem Bildschirm teilen sich Karte und Bedienelemente den verfügbaren Platz.',
  ],
  'Les horaires et les trajets ont un fond uni pour rester lisibles sur la carte.': [
    'Vertrektijden en routes hebben een effen achtergrond en blijven leesbaar op de kaart.',
    'Abfahrten und Routen bleiben dank eines einfarbigen Hintergrunds auf der Karte gut lesbar.',
  ],
  'Des nouvelles de ton bus': ['Zo rijdt je bus', 'Dein Bus im Blick'],
  'La carte garde ton bus en vue. Fais-la glisser pour explorer les alentours, puis touche « Suivre » pour le retrouver.':
    [
      'De kaart volgt je bus. Versleep de kaart om rond te kijken en tik op ‘Volgen’ om je bus terug te vinden.',
      'Die Karte folgt deinem Bus. Verschiebe sie zum Erkunden und tippe auf „Folgen“, um deinen Bus wiederzufinden.',
    ],
  'Avec « Trafic », repère les ralentissements. Si le réseau ne donne pas de retard, une estimation peut s’afficher à partir des passages récents.':
    [
      'Met ‘Verkeer’ zie je waar het verkeer vertraagt. Als de vervoerder geen vertraging meldt, kan je een schatting zien op basis van recente doorkomsten.',
      'Mit „Verkehr“ siehst du, wo es stockt. Meldet der Betreiber keine Verspätung, kann eine Schätzung anhand der letzten Durchfahrten erscheinen.',
    ],
  'Choisis l’heure et lance la recherche directement depuis la carte. Une vague t’indique que la recherche est en cours.':
    [
      'Kies het tijdstip en zoek je route meteen op de kaart. Een golfje laat zien dat het zoeken bezig is.',
      'Wähle die Uhrzeit und starte die Suche direkt auf der Karte. Eine Welle zeigt dir, dass die Suche läuft.',
    ],
  'Choisis ton heure dès l’accueil et passe aux horaires ou aux favoris en glissant sur la barre du bas.':
    [
      'Kies op het beginscherm het tijdstip en veeg over de onderste balk voor de vertrektijden of je favorieten.',
      'Wähle die Uhrzeit direkt auf dem Startbildschirm und streiche über die untere Leiste, um Abfahrten oder Favoriten zu öffnen.',
    ],
  'Ton trajet dès l’accueil': ['Je reis vanaf het beginscherm', 'Deine Fahrt direkt auf der Startseite'],
  'La carte suit mieux tes mouvements quand tu tournes le téléphone.': [
    'De kaart volgt je bewegingen beter als je je telefoon draait.',
    'Die Karte folgt deinen Bewegungen besser, wenn du dein Handy drehst.',
  ],
  'Tu peux vérifier si un message est arrivé par Bluetooth pendant que l’écran était éteint.': [
    'Je ziet of er een Bluetooth-bericht is binnengekomen terwijl je scherm uit was.',
    'Du siehst, ob bei ausgeschaltetem Bildschirm eine Bluetooth-Nachricht angekommen ist.',
  ],
  'Tu peux vérifier si un message Bluetooth est arrivé pendant que l’app était en arrière-plan.': [
    'Je ziet of er een Bluetooth-bericht is binnengekomen terwijl de app op de achtergrond draaide.',
    'Du siehst, ob eine Bluetooth-Nachricht angekommen ist, während die App im Hintergrund war.',
  ],
  'Ouvre le panneau de la carte pour choisir ton départ, ton arrivée, l’heure et ta ligne au même endroit.':
    [
      'Open het paneel op de kaart en kies op één plek je vertrekpunt, bestemming, tijd en lijn.',
      'Öffne das Feld auf der Karte und wähle Start, Ziel, Uhrzeit und Linie an einem Ort.',
    ],
  'Tu peux rejoindre ta ligne à pied même si un autre arrêt est plus proche. Suis les pointillés bleus jusqu’à l’entrée.':
    [
      'Je kunt naar de lijn van je keuze wandelen, ook als er een andere halte dichterbij is. Volg de blauwe stippen naar de ingang.',
      'Du kannst zu deiner Linie laufen, auch wenn eine andere Haltestelle näher liegt. Folge den blauen Punkten bis zum Eingang.',
    ],
  'Tester avec deux téléphones': ['Testen met twee telefoons', 'Mit zwei Handys testen'],
  'Sur les deux téléphones, active l’aide et autorise le Bluetooth. Avec Internet, choisis le même départ et touche « Je suis à bord ».':
    [
      'Schakel op beide telefoons de hulp in en sta Bluetooth toe. Kies met internet dezelfde rit en tik op ‘Ik ben ingestapt’.',
      'Aktiviere auf beiden Handys die Hilfe und erlaube Bluetooth. Wähle mit Internet dieselbe Fahrt und tippe auf „Ich bin eingestiegen“.',
    ],
  'Dans le suivi, attends « Message Bluetooth reçu » sur chaque téléphone. Coupe le Wi-Fi et les données mobiles des deux. Garde le Bluetooth activé.':
    [
      'Wacht in het ritoverzicht op ‘Bluetooth-bericht ontvangen’ op beide telefoons. Schakel dan op beide wifi en mobiele data uit. Laat Bluetooth aan.',
      'Warte in der Fahrtansicht auf beiden Handys auf „Bluetooth-Nachricht um“. Schalte dann WLAN und mobile Daten auf beiden aus. Lass Bluetooth eingeschaltet.',
    ],
  'Note l’heure et verrouille les deux écrans une minute. Au retour, regarde sur chacun si un message a été reçu pendant cette minute.':
    [
      'Noteer de tijd en vergrendel beide schermen één minuut. Kijk daarna op beide telefoons of er in die minuut een bericht is ontvangen.',
      'Merk dir die Uhrzeit und sperre beide Bildschirme für eine Minute. Prüfe danach auf beiden Handys, ob in dieser Minute eine Nachricht eingegangen ist.',
    ],
  'L’heure reste visible cinq minutes, tant que le partage est actif. Elle confirme l’échange, même sans signal GPS.':
    [
      'Het tijdstip blijft vijf minuten zichtbaar zolang je deelt. Het bevestigt de uitwisseling, ook zonder gps-signaal.',
      'Die Uhrzeit bleibt während der Freigabe fünf Minuten sichtbar. Sie bestätigt den Austausch auch ohne GPS-Empfang.',
    ],
  'En attente d’un message de ce trajet…': [
    'Wachten op een bericht van deze rit…',
    'Warten auf eine Nachricht von dieser Fahrt …',
  ],
  'En chemin': ['Onderweg', 'Unterwegs'],
  'Du bout du doigt': ['Met één veeg', 'Mit einem Wisch'],
  'Fais glisser ton doigt sur la barre du bas pour passer de la carte aux horaires, aux favoris ou aux transports.':
    [
      'Veeg over de balk onderaan om te wisselen tussen de kaart, de vertrektijden, je favorieten en de vervoersfilters.',
      'Wische über die Leiste unten, um zwischen Karte, Abfahrten, Favoriten und Verkehrsmitteln zu wechseln.',
    ],
  'Les boutons M2, M3 et M4 restent en place quand tu changes de ligne.': [
    'De knoppen M2, M3 en M4 blijven op hun plek als je van lijn wisselt.',
    'Die Tasten M2, M3 und M4 bleiben beim Linienwechsel an ihrem Platz.',
  ],
  'Dans un tunnel, les voyageurs du même trajet peuvent s’entraider entre iPhone et Android. Active l’aide avant de perdre le réseau.':
    [
      'In een tunnel kunnen reizigers op dezelfde rit elkaar helpen via iPhone en Android. Zet de hulp aan voordat je je verbinding verliest.',
      'Im Tunnel können sich Fahrgäste derselben Fahrt per iPhone und Android helfen. Aktiviere die Hilfe, solange du noch Netz hast.',
    ],
  'Quand tu recherches une mise à jour, tu vois la vérification en cours et son résultat.': [
    'Als je naar updates zoekt, zie je de voortgang en het resultaat.',
    'Bei der Suche nach Updates siehst du den Fortschritt und das Ergebnis.',
  ],
  'Le point bleu reste visible à l’arrêt. Si le signal faiblit, la carte te le dit.': [
    'De blauwe stip blijft zichtbaar als je stilstaat. De kaart laat je weten wanneer het signaal zwakker wordt.',
    'Der blaue Punkt bleibt auch im Stehen sichtbar. Die Karte zeigt dir, wenn das Signal schwächer wird.',
  ],
  'Vérification en cours…': ['Bezig met controleren…', 'Prüfung läuft…'],
  'Préciser ma position': ['Mijn locatie verfijnen', 'Standort präzisieren'],
  'Ta position est hors de la zone desservie.': [
    'Je bent buiten het bediende gebied.',
    'Du bist außerhalb des bedienten Gebiets.',
  ],
  'Position introuvable pour le moment': [
    'Locatie momenteel niet beschikbaar',
    'Standort momentan nicht verfügbar',
  ],
  'Choisir le départ': ['Vertrekpunt kiezen', 'Start auswählen'],
  'Choisir la destination': ['Bestemming kiezen', 'Ziel auswählen'],
  'Chercher un arrêt': ['Een halte zoeken', 'Haltestelle suchen'],
  'Plus simple en chemin': ['Makkelijker onderweg', 'Einfacher unterwegs'],
  'Dans les paramètres, active « Aide entre voyageurs » pour ton prochain trajet. Tu peux arrêter le partage quand tu veux.':
    [
      'Schakel in de instellingen ‘Hulp van reizigers’ in voor je volgende rit. Je kunt op elk moment stoppen met delen.',
      'Aktiviere in den Einstellungen „Unterwegs einander helfen“ für deine nächste Fahrt. Du kannst die Freigabe jederzeit beenden.',
    ],
  'La boussole tourne plus doucement avec toi, même quand tu passes le nord.': [
    'Het kompas draait vloeiender mee, ook als je voorbij het noorden draait.',
    'Der Kompass dreht sich gleichmäßiger mit dir, auch über Norden hinweg.',
  ],
  'En bas de l’écran, passe de la carte aux horaires, aux favoris et aux filtres de transport.': [
    'Onderaan wissel je tussen de kaart, de vertrektijden, je favorieten en de vervoersfilters.',
    'Wechsle unten zwischen Karte, Fahrplan, Favoriten und Filtern für Verkehrsmittel.',
  ],
  'La carte suit le mode sombre de ton téléphone.': [
    'De kaart volgt de donkere modus van je telefoon.',
    'Die Karte passt sich dem Dunkelmodus deines Smartphones an.',
  ],
  Nouveautés: ['Nieuw', 'Neuigkeiten'],
  'Revoir le tutoriel': ['Uitleg opnieuw bekijken', 'Anleitung wiederholen'],
  'Passer le tutoriel': ['Uitleg overslaan', 'Anleitung überspringen'],
  'Découvrir Haltigo': ['Ontdek Haltigo', 'Haltigo entdecken'],
  Participer: ['Deelnemen', 'Teilnehmen'],
  'Le partage démarrera à bord et s’arrêtera à la descente.': [
    'Delen begint aan boord en stopt zodra je uitstapt.',
    'Die Freigabe beginnt beim Einsteigen und endet beim Aussteigen.',
  ],
  'Le partage est facultatif. Ton GPS reste privé.': [
    'Delen is optioneel. Je gps-locatie blijft privé.',
    'Das Teilen ist freiwillig. Dein GPS-Standort bleibt privat.',
  ],
  'Si tu refuses le Bluetooth, le partage passe uniquement par Internet.': [
    'Zonder bluetooth deel je alleen via internet.',
    'Ohne Bluetooth wird nur über das Internet geteilt.',
  ],
  'Message Bluetooth reçu à {0}': [
    'Bluetooth-bericht ontvangen om {0}',
    'Bluetooth-Nachricht um {0} empfangen',
  ],
  'Reçu écran éteint à {0}': [
    'Met scherm uit ontvangen om {0}',
    'Bei ausgeschaltetem Display um {0} empfangen',
  ],
  'Reçu en arrière-plan à {0}': [
    'Op de achtergrond ontvangen om {0}',
    'Im Hintergrund um {0} empfangen',
  ],
  'Aide entre voyageurs': ['Hulp van reizigers', 'Unterwegs einander helfen'],
  'Participer au prochain trajet': [
    'Deelnemen aan de volgende rit',
    'Bei der nächsten Fahrt teilnehmen',
  ],
  'Aide et nouveautés': ['Hulp en nieuws', 'Hilfe und Neuigkeiten'],
  'Les arrêts près de toi': ['Haltes in de buurt', 'Haltestellen in der Nähe'],
  'Fais glisser le panneau vers le haut. Touche un arrêt pour voir les prochains départs. L’étoile le garde dans tes favoris.':
    [
      'Veeg het paneel omhoog. Tik op een halte om de volgende vertrekken te zien. Tik op de ster om ze te bewaren.',
      'Ziehe das Feld nach oben. Tippe auf eine Haltestelle, um die nächsten Abfahrten zu sehen. Mit dem Stern speicherst du sie als Favorit.',
    ],
  'Arrive à l’heure': ['Kom op tijd aan', 'Pünktlich ankommen'],
  'Touche « Où vas-tu ? » et choisis ta destination. Avec « Arriver avant », indique ton heure d’arrivée. La marche est comprise.':
    [
      'Tik op ‘Waar ga je naartoe?’ en kies je bestemming. Stel je aankomsttijd in met ‘Aankomst vóór’. Ook de wandeltijd telt mee.',
      'Tippe auf „Wohin möchtest du?“ und wähle dein Ziel. Stelle unter „Ankunft bis“ deine Ankunftszeit ein. Der Fußweg zählt mit.',
    ],
  'Choisis ta ligne': ['Kies je lijn', 'Wähle deine Linie'],
  'Dans « Transports », choisis ton réseau et ta ligne. Sur la carte, touche un véhicule pour voir sa destination et ses prochains arrêts.':
    [
      'Kies je net en je lijn onder ‘Vervoer’. Tik op een voertuig op de kaart voor de bestemming en de volgende haltes.',
      'Wähle unter „Verkehrsmittel“ dein Netz und deine Linie. Tippe auf der Karte auf ein Fahrzeug, um Ziel und nächste Haltestellen zu sehen.',
    ],
  'Suis ton trajet': ['Volg je reis', 'Unterwegs'],
  'Lance le guidage et indique quand tu montes à bord. ≈ indique une estimation, ◷ un signal plus ancien. Si le signal du TEC se perd, les horaires restent disponibles.':
    [
      'Start de begeleiding en geef aan wanneer je instapt. ≈ betekent een schatting, ◷ een ouder signaal. Valt het TEC-signaal weg, dan blijft de dienstregeling beschikbaar.',
      'Starte die Führung und gib an, wann du einsteigst. ≈ steht für eine Schätzung, ◷ für ein älteres Signal. Fällt das TEC-Signal aus, bleibt der Fahrplan verfügbar.',
    ],
  'Touche la boussole pour tourner la carte dans le sens de ton trajet. Touche-la à nouveau pour remettre le nord en haut.':
    [
      'Tik op het kompas om de kaart met je mee te laten draaien. Tik nogmaals om het noorden weer bovenaan te zetten.',
      'Tippe auf den Kompass, um die Karte in Fahrtrichtung zu drehen. Tippe erneut, um sie nach Norden auszurichten.',
    ],
  'La carte en direct': ['De livekaart', 'Die Live-Karte'],
  'La carte affiche les bus et trams du TEC qui ont envoyé une position récente. Les autres restent dans les horaires.':
    [
      'Op de kaart zie je TEC-bussen en -trams die onlangs hun positie doorgaven. De andere ritten vind je in de dienstregeling.',
      'Die Karte zeigt Busse und Bahnen des TEC mit aktueller Positionsmeldung. Die anderen Fahrten stehen weiter im Fahrplan.',
    ],
  'Deux véhicules au même endroit ? Touche leurs numéros pour choisir celui que tu veux suivre.': [
    'Twee voertuigen op dezelfde plek? Tik op hun nummers en kies welk voertuig je wilt volgen.',
    'Zwei Fahrzeuge am selben Ort? Tippe auf ihre Nummern und wähle das Fahrzeug aus, dem du folgen möchtest.',
  ],
  'Les arrêts sont plus faciles à repérer et tu peux faire défiler les panneaux jusqu’en bas.': [
    'Haltes zijn duidelijker herkenbaar en je kunt nu helemaal naar beneden scrollen.',
    'Haltestellen sind leichter zu erkennen und du kannst bis zum Ende der Listen scrollen.',
  ],
  'Tu peux revoir le tutoriel à tout moment dans les paramètres.': [
    'Je kunt de uitleg altijd opnieuw bekijken in de instellingen.',
    'Du kannst die Anleitung jederzeit in den Einstellungen erneut öffnen.',
  ],
  'La carte et les arrêts': ['Kaart en haltes', 'Karte und Haltestellen'],
  'Retrouve les départs de la SNCB, du TEC, de la STIB et de De Lijn dans une seule appli.': [
    'Je vindt de vertrekken van NMBS, TEC, MIVB en De Lijn in één app.',
    'In einer App findest du die Abfahrten von SNCB, TEC, STIB und De Lijn.',
  ],
  'Départ estimé': ['Geschat vertrek', 'Geschätzte Abfahrt'],
  'Les favoris et les réglages restent sur ton téléphone. Pour calculer un trajet, Haltigo reçoit les points de départ et d’arrivée. La carte et certains itinéraires à pied utilisent Google Maps.':
    [
      'Je favorieten en instellingen blijven op je telefoon. Om je reis te plannen ontvangt Haltigo de vertrek- en aankomstpunten. De kaart en sommige wandelroutes gebruiken Google Maps.',
      'Favoriten und Einstellungen bleiben auf deinem Telefon. Für die Routenberechnung erhält Haltigo Start und Ziel. Die Karte und einige Fußwege nutzen Google Maps.',
    ],
  'Arrêter le suivi ?': ['Volgen stoppen?', 'Begleitung beenden?'],
  'Attendre à l’arrêt': ['Aan de halte wachten', 'An der Haltestelle warten'],
  'Autoriser l’installation': ['Installatie toestaan', 'Installation erlauben'],
  'Capteurs du téléphone': ['Telefoonsensoren', 'Telefonsensoren'],
  'Choisis une heure à venir.': [
    'Kies een tijdstip in de toekomst.',
    'Wähle eine Uhrzeit in der Zukunft.',
  ],
  Confidentialité: ['Privacy', 'Datenschutz'],
  'Je ne suis pas à bord': ['Ik ben niet ingestapt', 'Ich bin nicht eingestiegen'],
  'Partir maintenant': ['Nu vertrekken', 'Jetzt abfahren'],
  'Visite 3D': ['3D-verkenning', '3D-Rundgang'],
  Réseau: ['Vervoerder', 'Netz'],
  Agrandir: ['Vergroten', 'Vergrößern'],
  Itinéraires: ['Routes', 'Verbindungen'],
  'Aide à reconnaître la marche et la montée à bord.': [
    'Helpt bij het herkennen van wandelen en instappen.',
    'Hilft, Fußwege und das Einsteigen zu erkennen.',
  ],
  Autorisations: ['Machtigingen', 'Berechtigungen'],
  'Comment ça marche': ['Zo werkt het', 'So funktioniert es'],
  'Détection des déplacements': ['Bewegingsdetectie', 'Bewegungserkennung'],
  Sélectionné: ['Geselecteerd', 'Ausgewählt'],
  'Horaires indisponibles': ['Dienstregeling niet beschikbaar', 'Fahrplan nicht verfügbar'],
  'Activer les notifications': ['Meldingen inschakelen', 'Mitteilungen aktivieren'],
  'Actualisation en attente': ['Wachten op een update', 'Aktualisierung ausstehend'],
  'Aider les voyageurs de cette rame': [
    'Reizigers op deze rit helpen',
    'Mitreisenden auf dieser Fahrt helfen',
  ],
  'Ajoute un arrêt à tes favoris avec l’étoile.': [
    'Voeg een halte toe aan je favorieten met de ster.',
    'Füge eine Haltestelle mit dem Stern zu deinen Favoriten hinzu.',
  ],
  Appliquer: ['Toepassen', 'Anwenden'],
  'Arrivée à confirmer': ['Aankomst nog niet bevestigd', 'Ankunft noch unbestätigt'],
  'Arrêter le suivi': ['Volgen stoppen', 'Verfolgung beenden'],
  'Aucun arrêt à proximité': ['Geen haltes in de buurt', 'Keine Haltestellen in der Nähe'],
  'Aucun départ pour cette sélection.': [
    'Geen vertrek voor deze keuze.',
    'Keine Abfahrten für diese Auswahl.',
  ],
  'Aucun résultat': ['Geen resultaten', 'Keine Ergebnisse'],
  'Aucun trajet pour cette sélection.': [
    'Geen rit gevonden voor deze keuze.',
    'Keine Verbindung für diese Auswahl.',
  ],
  'Autres arrêts': ['Andere haltes', 'Weitere Haltestellen'],
  'Bâtiments 3D': ['3D-gebouwen', '3D-Gebäude'],
  'Choisir cette ligne': ['Deze lijn kiezen', 'Diese Linie wählen'],
  'Choisir une ligne': ['Kies een lijn', 'Linie wählen'],
  'Choisis le départ et l’arrivée.': ['Kies je vertrekpunt en bestemming.', 'Wähle Start und Ziel.'],
  'Choisis ta destination, ton réseau et l’heure à laquelle tu veux arriver.': [
    'Kies je bestemming, je vervoerder en je gewenste aankomsttijd.',
    'Wähle dein Ziel, das Verkehrsnetz und deine gewünschte Ankunftszeit.',
  ],
  'Commence la marche puis indique quand tu montes à bord.': [
    'Start de wandelroute en geef daarna aan wanneer je instapt.',
    'Starte den Fußweg und gib anschließend an, wann du einsteigst.',
  ],
  Correspondance: ['Overstap', 'Umstieg'],
  'Course terminée': ['Rit beëindigd', 'Fahrt beendet'],
  'Descendre à {0}': ['Uitstappen bij {0}', 'Ausstieg an der Haltestelle {0}'],
  'D’ici': ['Vanaf hier', 'Von hier'],
  'En direct ou estimé': ['Live of geschat', 'Live oder geschätzt'],
  'Estimation des voyageurs': ['Schatting van reizigers', 'Schätzung von Mitreisenden'],
  'Explore la carte': ['Verken de kaart', 'Erkunde die Karte'],
  Favoris: ['Favorieten', 'Favoriten'],
  'Guidage vocal': ['Spraakbegeleiding', 'Sprachführung'],
  'Horaires prévus uniquement': ['Alleen geplande tijden', 'Nur Fahrplanzeiten'],
  'Hors itinéraire': ['Buiten de route', 'Abseits der Route'],
  Inverser: ['Omwisselen', 'Tauschen'],
  'Itinéraire à pied en version bêta. Certains trottoirs et chemins peuvent manquer.': [
    'Wandelroute in bèta. Sommige voetpaden en trottoirs ontbreken mogelijk.',
    'Fußweg in der Betaversion. Manche Gehwege und Pfade können fehlen.',
  ],
  'Je descends': ['Ik stap uit', 'Ich steige aus'],
  'La carte s’ouvrira ici. Tu peux modifier ce choix dans les paramètres.': [
    'De kaart opent hier. Je kunt dit wijzigen in de instellingen.',
    'Hier öffnet sich die Karte. Du kannst die Auswahl in den Einstellungen ändern.',
  ],
  'Le partage entre voyageurs est facultatif. Il s’arrête à la fin de chaque trajet.': [
    'Delen met reizigers is vrijwillig en stopt na elke rit.',
    'Das Teilen mit Mitreisenden ist freiwillig und endet nach jeder Fahrt.',
  ],
  'Les horaires ont changé. Relance la recherche.': [
    'De dienstregeling is gewijzigd. Zoek opnieuw.',
    'Der Fahrplan hat sich geändert. Suche erneut.',
  ],
  'Localisation activée': ['Locatie ingeschakeld', 'Standort aktiviert'],
  'Notifications activées': ['Meldingen ingeschakeld', 'Mitteilungen aktiviert'],
  'Notifications à chaque arrêt': ['Meldingen bij elke halte', 'Mitteilung an jeder Haltestelle'],
  'Numéro de ligne': ['Lijnnummer', 'Liniennummer'],
  'Orienter au nord': ['Naar het noorden richten', 'Nach Norden ausrichten'],
  'Ouvrir la carte': ['Open de kaart', 'Karte öffnen'],
  'Partage en attente de connexion': [
    'Wachten op verbinding om te delen',
    'Teilen wartet auf Verbindung',
  ],
  'Pendant ce trajet, partage uniquement ta progression entre les arrêts, sans nom ni coordonnées GPS.':
    [
      'Deel tijdens deze rit alleen je voortgang tussen haltes, zonder naam of gps-coördinaten.',
      'Teile auf dieser Fahrt nur deinen Fortschritt zwischen Haltestellen, ohne Namen oder GPS-Koordinaten.',
    ],
  'Position GPS': ['Gps-positie', 'GPS-Position'],
  'Prépare ton trajet': ['Plan je rit', 'Plane deine Fahrt'],
  Recalculer: ['Herberekenen', 'Neu berechnen'],
  'Recherche indisponible': ['Zoeken niet beschikbaar', 'Suche nicht verfügbar'],
  'Repère les arrêts proches et suis le trajet, même écran verrouillé.': [
    'Ontdek haltes in de buurt en volg je rit, ook als je scherm vergrendeld is.',
    'Finde Haltestellen in der Nähe und verfolge deine Fahrt auch bei gesperrtem Bildschirm.',
  ],
  'Sans position récente, les véhicules avancent d’après les horaires.': [
    'Zonder recente locatie bewegen voertuigen op basis van de dienstregeling.',
    'Ohne aktuelle Position bewegen sich Fahrzeuge nach Fahrplan.',
  ],
  'Suis le trajet': ['Volg je rit', 'Verfolge die Fahrt'],
  Suivant: ['Volgende', 'Weiter'],
  Terminer: ['Afronden', 'Beenden'],
  'Tes transports en Belgique': [
    'Je openbaar vervoer in België',
    'Dein Nah- und Fernverkehr in Belgien',
  ],
  'Touche une ligne, un véhicule ou un arrêt pour voir les horaires.': [
    'Tik op een lijn, voertuig of halte voor de dienstregeling.',
    'Tippe auf eine Linie, ein Fahrzeug oder eine Haltestelle, um die Fahrzeiten zu sehen.',
  ],
  'Tout est facultatif. Tu peux changer d’avis dans les paramètres.': [
    'Alles is optioneel. Je kunt dit later wijzigen in de instellingen.',
    'Alles ist freiwillig. Du kannst deine Auswahl in den Einstellungen ändern.',
  ],
  'Trajets proposés': ['Voorgestelde ritten', 'Vorgeschlagene Verbindungen'],
  'Tu es arrivé à {0}': ['Je bent aangekomen bij {0}', 'Du bist bei {0} angekommen'],
  'Un rappel à chaque arrêt pendant le trajet que tu démarres.': [
    'Een herinnering bij elke halte tijdens je rit.',
    'Eine Erinnerung an jeder Haltestelle während deiner Fahrt.',
  ],
  'Vers ici': ['Naar hier', 'Hierhin'],
  'Ville de départ': ['Startstad', 'Startstadt'],
  'Vitesse de marche': ['Wandelsnelheid', 'Gehgeschwindigkeit'],
  'Voir ma correspondance': ['Mijn overstap bekijken', 'Meinen Anschluss ansehen'],
  'Véhicules 3D': ['3D-voertuigen', '3D-Fahrzeuge'],
  'Ouvre Haltigo Maps et autorise la localisation pour démarrer.': [
    'Open Haltigo Maps en geef toegang tot je locatie om te starten.',
    'Öffne Haltigo Maps und erlaube den Standortzugriff zum Starten.',
  ],
  accéléromètre: ['versnellingsmeter', 'Beschleunigungssensor'],
  'Installe une voix française hors connexion dans Android.': [
    'Installeer in Android een Nederlandse stem voor offlinegebruik.',
    'Installiere unter Android eine deutsche Offline-Stimme.',
  ],
  'Carte indisponible': ['Kaart niet beschikbaar', 'Karte nicht verfügbar'],
  'Rouvre la carte ou actualise Android System WebView. Le suivi en cours reste actif.': [
    'Open de kaart opnieuw of werk Android System WebView bij. De ritbegeleiding blijft actief.',
    'Öffne die Karte erneut oder aktualisiere Android System WebView. Die laufende Begleitung bleibt aktiv.',
  ],
  'Horaires en cours d’actualisation. Réessaie dans un instant.': [
    'De dienstregeling wordt bijgewerkt. Probeer het zo opnieuw.',
    'Fahrplan wird aktualisiert. Versuche es gleich noch einmal.',
  ],
  'Un trajet est déjà en cours. Termine-le avant d’en démarrer un autre.': [
    'Je volgt al een reis. Beëindig die voor je een andere start.',
    'Eine Fahrt läuft bereits. Beende sie, bevor du eine neue startest.',
  ],
  'Lance le suivi dans l’heure avant le départ et vérifie que le tram circule.': [
    'Start de begeleiding in het uur voor vertrek en controleer of de tram rijdt.',
    'Starte die Begleitung frühestens eine Stunde vor Abfahrt und prüfe, ob die Tram fährt.',
  ],
  'Cette option n’est pas disponible sur ce téléphone.': [
    'Deze optie is niet beschikbaar op deze telefoon.',
    'Diese Option ist auf diesem Telefon nicht verfügbar.',
  ],
  'Autoriser la localisation': ['Locatie toestaan', 'Standortzugriff erlauben'],
  'Le suivi actif utilise la position pendant le trajet. Tu peux toujours consulter les horaires sans autorisation.':
    [
      'De begeleiding gebruikt je locatie tijdens je reis. De dienstregeling kun je ook zonder toestemming raadplegen.',
      'Die Begleitung nutzt während der Fahrt deinen Standort. Fahrpläne kannst du auch ohne Standortfreigabe ansehen.',
    ],
  Réglages: ['Instellingen', 'Einstellungen'],
  'Plus tard': ['Later', 'Später'],
  'Localisation désactivée': ['Locatie uitgeschakeld', 'Ortung ausgeschaltet'],
  'Active la localisation du téléphone puis redémarre le suivi.': [
    'Schakel locatie in op je telefoon en start de begeleiding opnieuw.',
    'Aktiviere die Standortbestimmung und starte die Begleitung erneut.',
  ],
  'Ouvrir les réglages': ['Instellingen openen', 'Einstellungen öffnen'],
  'Notifications désactivées. Tu peux suivre le trajet dans l’application.': [
    'Meldingen staan uit. Je kunt je rit in de app volgen.',
    'Benachrichtigungen sind ausgeschaltet. Du kannst die Fahrt in der App verfolgen.',
  ],
  'Démarrage impossible. Vérifie la localisation et le départ.': [
    'Starten lukt niet. Controleer je locatie en vertrek.',
    'Start nicht möglich. Prüfe Standort und Abfahrt.',
  ],
  'Position du téléphone': ['Locatie van je telefoon', 'Telefonstandort'],
  'Estimation avec les capteurs': ['Schatting met sensoren', 'Schätzung mit Sensoren'],
  'En attente de localisation': ['Wachten op locatie', 'Warten auf Standort'],
  'Dernière position connue': ['Laatst bekende locatie', 'Letzter bekannter Standort'],
  'Fin du trajet Haltigo Maps': [
    'Einde van je reis met Haltigo Maps',
    'Ende der Fahrt mit Haltigo Maps',
  ],
  'Montée détectée · {0}': ['Instappen gedetecteerd · {0}', 'Einstieg erkannt · {0}'],
  'ta destination': ['je bestemming', 'deinem Ziel'],
  'Hors de l’itinéraire': ['Buiten de route', 'Abseits der Route'],
  'Marche vers {0}': ['Wandel naar {0}', 'Gehe zu {0}'],
  'Ouvre la carte pour recalculer': [
    'Open de kaart voor een nieuwe route',
    'Öffne die Karte für eine neue Route',
  ],
  'Guidage en pause · position imprécise': [
    'Begeleiding gepauzeerd · onnauwkeurige locatie',
    'Führung pausiert · ungenauer Standort',
  ],
  'Dans {0} · {1} à pied': ['Over {0} · {1} te voet', 'In {0} · {1} zu Fuß'],
  'Je suis arrivé': ['Ik ben aangekomen', 'Ich bin angekommen'],
  'Je suis à la station': ['Ik ben aan de halte', 'Ich bin an der Haltestelle'],
  'Trajet supprimé': ['Rit afgeschaft', 'Fahrt entfällt'],
  'À quai': ['Aan het perron', 'Am Bahnsteig'],
  'Départ prévu à {0}': ['Gepland vertrek om {0}', 'Geplante Abfahrt um {0}'],
  'Départ imminent': ['Vertrek zo meteen', 'Abfahrt in Kürze'],
  'Départ dans {0}': ['Vertrek over {0}', 'Abfahrt in {0}'],
  '{0} · vers {1}': ['{0} · richting {1}', '{0} · Richtung {1}'],
  'Changer de tram': ['Overstappen', 'Tram wechseln'],
  'Continuer à pied': ['Te voet verdergaan', 'Zu Fuß weiter'],
  'Terminer le trajet': ['Reis beëindigen', 'Fahrt beenden'],
  Après: ['Na', 'Nach'],
  'Prochain arrêt · {0}': ['Volgende halte · {0}', 'Nächste Haltestelle · {0}'],
  'Descends ici · {0}': ['Stap hier uit · {0}', 'Hier aussteigen · {0}'],
  'Prépare-toi à descendre': ['Maak je klaar om uit te stappen', 'Zum Aussteigen bereit machen'],
  'Prochain arrêt · {0}{1}': ['Volgende halte · {0}{1}', 'Nächste Haltestelle · {0}{1}'],
  'Vérifie ta position': ['Controleer je locatie', 'Prüfe deinen Standort'],
  'Arrivée prévue · {0}': ['Verwachte aankomst · {0}', 'Erwartete Ankunft · {0}'],
  'Descends à {0}': ['Stap uit bij {0}', 'Bei {0} aussteigen'],
  'La position s’éloigne de la ligne': ['Je beweegt weg van de lijn', 'Du entfernst dich von der Linie'],
  'Puis {0} · {1}': ['Daarna {0} · {1}', 'Dann {0} · {1}'],
  'Fin du guidage': ['Einde van de begeleiding', 'Ende der Führung'],
  'Vérifie si tu peux prendre le départ suivant.': [
    'Kijk of je de volgende rit kunt nemen.',
    'Prüfe, ob du die nächste Verbindung nehmen kannst.',
  ],
  'Les notifications sont désactivées.': [
    'Meldingen zijn uitgeschakeld.',
    'Benachrichtigungen sind deaktiviert.',
  ],
  'Le canal de suivi est désactivé.': [
    'Het meldingskanaal voor ritbegeleiding staat uit.',
    'Der Benachrichtigungskanal für die Fahrt ist deaktiviert.',
  ],
  'Notification de trajet classique · Android 16 requis pour les mises à jour en direct.': [
    'Gewone ritmelding · voor live-updates is Android 16 nodig.',
    'Klassische Fahrtbenachrichtigung · Live-Updates erfordern Android 16.',
  ],
  'Mise en avant non autorisée. Ouvre les paramètres de notification.': [
    'Uitgelichte meldingen niet toegestaan. Open de meldingsinstellingen.',
    'Hervorhebung nicht erlaubt. Öffne die Benachrichtigungseinstellungen.',
  ],
  'Mise en avant autorisée. Vérification pendant le trajet.': [
    'Uitgelichte meldingen toegestaan. Controle tijdens de reis.',
    'Hervorhebung erlaubt. Prüfung während der Fahrt.',
  ],
  'Android a mis en avant la notification de ce trajet.': [
    'Android heeft de melding van deze reis uitgelicht.',
    'Android hat die Benachrichtigung für diese Fahrt hervorgehoben.',
  ],
  'Android affiche actuellement la notification classique.': [
    'Android toont momenteel de gewone melding.',
    'Android zeigt derzeit die klassische Benachrichtigung.',
  ],
  'Mise en avant gérée par ton téléphone.': [
    'Je telefoon beheert uitgelichte meldingen.',
    'Dein Telefon verwaltet die Hervorhebung.',
  ],
  'Suivi du trajet': ['Ritbegeleiding', 'Fahrtbegleitung'],
  'Progression et prochain arrêt pendant le guidage': [
    'Voortgang en volgende halte tijdens de begeleiding',
    'Verlauf und nächste Haltestelle während der Führung',
  ],
  'Passage à chaque arrêt': ['Melding aan elke halte', 'Hinweis an jeder Haltestelle'],
  'Descente et correspondance': ['Uitstappen en overstappen', 'Ausstieg und Umstieg'],
  Arrêter: ['Stoppen', 'Beenden'],
  'Trajet à pied': ['Wandelroute', 'Fußweg'],
  'Les mises à jour sont réservées à la version officielle de Haltigo Maps.': [
    'Updates zijn alleen beschikbaar in de officiële versie van Haltigo Maps.',
    'Updates sind nur für die offizielle Version von Haltigo Maps verfügbar.',
  ],
  'Le fichier n’est plus disponible. Télécharge-le à nouveau.': [
    'Bestand niet meer beschikbaar. Download het opnieuw.',
    'Datei nicht mehr verfügbar. Lade sie erneut herunter.',
  ],
  'Vérification indisponible. Vérifie ta connexion et réessaie.': [
    'Controle niet beschikbaar. Controleer je verbinding en probeer het opnieuw.',
    'Prüfung nicht verfügbar. Prüfe deine Verbindung und versuche es erneut.',
  ],
  'Tu utilises la dernière version.': [
    'Je gebruikt de nieuwste versie.',
    'Du verwendest die neueste Version.',
  ],
  'Téléchargement interrompu. Vérifie ta connexion et l’espace disponible.': [
    'Download onderbroken. Controleer je verbinding en de vrije ruimte.',
    'Download unterbrochen. Prüfe deine Verbindung und den freien Speicherplatz.',
  ],
  'Le fichier reçu n’a pas pu être vérifié. Télécharge-le à nouveau.': [
    'Het ontvangen bestand kon niet worden gecontroleerd. Download het opnieuw.',
    'Die empfangene Datei konnte nicht überprüft werden. Lade sie erneut herunter.',
  ],
  'Téléchargement annulé.': ['Download geannuleerd.', 'Download abgebrochen.'],
  'Le fichier est absent ou invalide. Télécharge-le à nouveau.': [
    'Het bestand ontbreekt of is ongeldig. Download het opnieuw.',
    'Die Datei fehlt oder ist ungültig. Lade sie erneut herunter.',
  ],
  'L’installateur Android est indisponible sur ce téléphone.': [
    'Het Android-installatieprogramma is niet beschikbaar op deze telefoon.',
    'Das Android-Installationsprogramm ist auf diesem Telefon nicht verfügbar.',
  ],
  'Actualise Android System WebView pour le suivi écran verrouillé.': [
    'Werk Android System WebView bij voor begeleiding met vergrendeld scherm.',
    'Aktualisiere Android System WebView für die Begleitung bei gesperrtem Bildschirm.',
  ],
  'Le plan d’accès est indisponible. Tes horaires restent accessibles.': [
    'Het toegangsplan is niet beschikbaar. De dienstregeling blijft beschikbaar.',
    'Der Zugangsplan ist nicht verfügbar. Die Fahrpläne bleiben zugänglich.',
  ],
  'Correspondance · {0}': ['Overstap · {0}', 'Umstieg · {0}'],
  'Direction {0}': ['Richting {0}', 'Richtung {0}'],
  'Rejoins {0}': ['Ga naar {0}', 'Gehe zu {0}'],
  'Perturbation · {0}': ['Storing · {0}', 'Störung · {0}'],
  '{0} arrêt restant': ['Nog {0} halte', 'Noch {0} Haltestelle'],
  '{0} arrêts restants': ['Nog {0} haltes', 'Noch {0} Haltestellen'],
} as const
// Keep navigation phrases in sync with the Android sources. A newly
// introduced message without both translations must fail the build.
const keys = new Set<string>()
for (const file of new Bun.Glob('android/app/src/main/java/**/*.kt').scanSync('.')) {
  const code = await Bun.file(file).text()
  for (const match of code.matchAll(/\b(?:tr|localized)\(\s*"([^"]+)"/g)) keys.add(match[1])
}
export const nativeMessages: Record<string, readonly [string, string]> = { ...messages, ...native }
for (const key of [...keys].sort()) {
  const pair = native[key as keyof typeof native] ?? messages[key as keyof typeof messages]
  if (!pair?.[0] || !pair[1]) throw new Error('Missing Dutch or German guidance for ' + key)
  nativeMessages[key] = pair
}
