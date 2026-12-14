import { messages } from '../../shared/messages'

// The navigation service also runs with the WebView asleep. Only bundle
// the phrases it needs. Keep shared labels in the main catalogue.
const native = {
  'Ouvre Haltigo Maps et autorise la localisation pour démarrer.': [
    'Open Haltigo Maps en geef toegang tot je locatie om te starten.',
    'Öffne Haltigo Maps und erlaube den Standortzugriff zum Starten.',
  ],
  'Démarrage…': ['Starten…', 'Startet…'],
  'Position en attente': ['Wachten op locatie', 'Standort ausstehend'],
  'activité non autorisée': ['activiteit niet toegestaan', 'Aktivität nicht erlaubt'],
  'marche détectée': ['stappen gedetecteerd', 'Gehen erkannt'],
  'véhicule détecté': ['voertuig gedetecteerd', 'Fahrzeug erkannt'],
  'activité en écoute': ['activiteitsherkenning aan', 'Aktivitätserkennung aktiv'],
  'activité indisponible': ['activiteit niet beschikbaar', 'Aktivität nicht verfügbar'],
  accéléromètre: ['versnellingsmeter', 'Beschleunigungssensor'],
  pas: ['stappen', 'Schritte'],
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
  'Rame localisée par le TEC': ['Tram gelokaliseerd door de TEC', 'Tram von TEC geortet'],
  'Estimation avec les capteurs': ['Schatting met sensoren', 'Schätzung mit Sensoren'],
  'En attente de localisation': ['Wachten op locatie', 'Warten auf Standort'],
  'Dernière position connue': ['Laatst bekende locatie', 'Letzter bekannter Standort'],
  'Fin du trajet Haltigo Maps': [
    'Einde van je reis met Haltigo Maps',
    'Ende der Fahrt mit Haltigo Maps',
  ],
  'Montée détectée · {0}': ['Instappen gedetecteerd · {0}', 'Einstieg erkannt · {0}'],
  'Direction {0}. Vérifie la rame.': [
    'Richting {0}. Controleer je tram.',
    'Richtung {0}. Prüfe deine Tram.',
  ],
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
  'Choisis une autre rame dans ton itinéraire.': [
    'Kies een andere tram voor je reis.',
    'Wähle eine andere Tram für deine Fahrt.',
  ],
  'La rame semble déjà partie. Vérifie ton départ.': [
    'De tram lijkt al vertrokken. Controleer je vertrek.',
    'Die Tram scheint schon abgefahren zu sein. Prüfe deine Abfahrt.',
  ],
  'Rejoins la station. Le suivi à bord reste disponible manuellement.': [
    'Ga naar de halte. Je kunt de ritbegeleiding nog handmatig starten.',
    'Gehe zur Haltestelle. Du kannst die Fahrtbegleitung weiterhin manuell starten.',
  ],
  'Changer de tram': ['Overstappen', 'Tram wechseln'],
  'Continuer à pied': ['Te voet verdergaan', 'Zu Fuß weiter'],
  'Terminer le trajet': ['Reis beëindigen', 'Fahrt beenden'],
  Après: ['Na', 'Nach'],
  'Prochain arrêt · {0}': ['Volgende halte · {0}', 'Nächste Haltestelle · {0}'],
  'Arrivée prévue · vérifie la station avant de descendre': [
    'Verwachte aankomst · controleer de halte voor je uitstapt',
    'Erwartete Ankunft · prüfe vor dem Aussteigen die Haltestelle',
  ],
  'Descends ici · {0}': ['Stap hier uit · {0}', 'Hier aussteigen · {0}'],
  'Prépare-toi à descendre': ['Maak je klaar om uit te stappen', 'Zum Aussteigen bereit machen'],
  'Prochain arrêt · {0}{1}': ['Volgende halte · {0}{1}', 'Nächste Haltestelle · {0}{1}'],
  'Vérifie ta position': ['Controleer je locatie', 'Prüfe deinen Standort'],
  'Arrivée prévue · {0}': ['Verwachte aankomst · {0}', 'Erwartete Ankunft · {0}'],
  'Descends à {0}': ['Stap uit bij {0}', 'Bei {0} aussteigen'],
  'La position s’éloigne de la ligne': ['Je beweegt weg van de lijn', 'Du entfernst dich von der Linie'],
  'Puis {0} · {1}': ['Daarna {0} · {1}', 'Dann {0} · {1}'],
  'Service perturbé. Vérifie les annonces dans la rame.': [
    'Verstoorde dienst. Luister naar de aankondigingen in de tram.',
    'Betrieb gestört. Achte auf die Ansagen in der Tram.',
  ],
  'Fin du guidage': ['Einde van de begeleiding', 'Ende der Führung'],
  'Rejoins le quai vers {0}': ['Ga naar het perron richting {0}', 'Gehe zum Bahnsteig Richtung {0}'],
  'Départ difficile à rejoindre. Vérifie le tram suivant.': [
    'Dit vertrek wordt krap. Controleer de volgende tram.',
    'Diese Abfahrt ist knapp. Prüfe die nächste Tram.',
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
  'Position ± {0} m': ['Locatie ± {0} m', 'Standort ± {0} m'],
  'Correspondance · {0}': ['Overstap · {0}', 'Umstieg · {0}'],
  'Direction {0}': ['Richting {0}', 'Richtung {0}'],
  'Rejoins {0}': ['Ga naar {0}', 'Gehe zu {0}'],
  'Perturbation · {0}': ['Storing · {0}', 'Störung · {0}'],
  '{0} arrêt restant': ['Nog {0} halte', 'Noch {0} Haltestelle'],
  '{0} arrêts restants': ['Nog {0} haltes', 'Noch {0} Haltestellen'],
} as const
const shared = [
  'Réessayer',
  'Fermer',
  'Annuler',
  'Station indiquée',
  'Estimation horaire',
  'Tu es arrivé',
  'Arrêt non desservi',
  'Je suis à bord',
  'Dans {0}',
  'estimation',
  'min',
] as const satisfies readonly (keyof typeof messages)[]
export const nativeMessages: Record<string, readonly [string, string]> = {
  ...Object.fromEntries(shared.map((key) => [key, messages[key]])),
  ...native,
}
