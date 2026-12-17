// Append new rider-facing editions at the front. A build number alone
// must never reopen the tour or repeat unchanged release notes.
export const riderGuide = {
  steps: [
    {
      kind: 'stop',
      title: 'Les arrêts près de toi',
      body: 'Touche un arrêt pour voir les départs. Essaie l’étoile pour le retrouver dans Favoris.',
    },
    {
      kind: 'arrive',
      title: 'Choisis ton heure d’arrivée',
      body: 'Renseigne ton départ et ta destination. Touche « Arriver avant » pour fixer l’heure. La marche est comprise.',
    },
    {
      kind: 'line',
      title: 'Choisis ta ligne',
      body: 'Dans « Transports », choisis ton réseau et ton mode de transport. Essaie le M2 pour ne voir que cette ligne.',
    },
    {
      kind: 'ride',
      title: 'Suis ton trajet',
      body: 'Touche un véhicule sur la carte. Quand tu montes, touche « Je suis à bord » pour suivre les arrêts. Le signe ≈ indique une estimation.',
    },
  ],
  notes: [
    {
      id: 'smoother-rides',
      title: 'La carte suit ton rythme',
      ios: [
        'Sur ton iPhone, tu peux maintenant activer ou désactiver « Capteurs du téléphone » dans les paramètres. Les mesures restent sur ton iPhone.',
      ],
      android: [
        'Tu peux désactiver les capteurs du téléphone dans les paramètres. Les mesures restent sur ton téléphone.',
      ],
      lines: [
        'Quand une nouvelle position arrive, ton bus ou ton métro se déplace plus doucement le long de la ligne.',
        'Après « Je suis à bord », la carte utilise ta vitesse et les mouvements de ton téléphone pour mieux suivre le trajet.',
        'Tu peux utiliser Haltigo en anglais et nous écrire depuis les paramètres.',
      ],
    },
    {
      id: 'on-board-in-tunnels',
      title: 'Garde ta rame en vue',
      ios: ['À Charleroi, la rame avance plus régulièrement entre deux arrêts.'],
      android: [
        'Quand tu reprends le guidage, la carte se centre sur ton trajet, même si tu es monté en cours de ligne.',
      ],
      lines: [
        'Après « Je suis à bord », ta rame reste visible dans le tunnel tant que Haltigo peut estimer ta position. Le signe ≈ indique une estimation.',
        'Sur les lignes qui empruntent deux fois la même rue, le bus suit mieux le bon sens du trajet.',
      ],
    },
    {
      id: 'travel-your-way',
      title: 'Ta carte, à ta façon',
      ios: ['Les horaires et les trajets ont un fond uni pour rester lisibles sur la carte.'],
      android: ['Sur un écran plié, la carte et les commandes se partagent la place disponible.'],
      lines: [
        'Dans les paramètres, choisis le thème clair, le thème sombre ou celui de ton téléphone.',
        'Essaie un trajet dans le tutoriel, sans modifier tes favoris ni lancer de guidage.',
        'Les retards tiennent mieux compte des passages récents, même quand il manque une heure de passage.',
      ],
    },
    {
      id: 'follow-and-traffic',
      title: 'Des nouvelles de ton bus',
      android: [
        'Choisis l’heure et lance la recherche directement depuis la carte. Une vague t’indique que la recherche est en cours.',
      ],
      ios: [
        'Choisis ton heure dès l’accueil et passe aux horaires ou aux favoris en glissant sur la barre du bas.',
      ],
      lines: [
        'La carte garde ton bus en vue. Fais-la glisser pour explorer les alentours, puis touche « Suivre » pour le retrouver.',
        'Avec « Trafic », repère les ralentissements. Si le réseau ne donne pas de retard, une estimation peut s’afficher à partir des passages récents.',
      ],
    },
    {
      id: 'planner-on-the-map',
      title: 'Ton trajet dès l’accueil',
      android: [
        'Tu peux vérifier si un message est arrivé par Bluetooth pendant que l’écran était éteint.',
      ],
      ios: [
        'Tu peux vérifier si un message Bluetooth est arrivé pendant que l’app était en arrière-plan.',
      ],
      lines: [
        'Ouvre le panneau de la carte pour choisir ton départ, ton arrivée, l’heure et ta ligne au même endroit.',
        'Tu peux rejoindre ta ligne à pied même si un autre arrêt est plus proche. Suis les pointillés bleus jusqu’à l’entrée.',
        'La carte suit mieux tes mouvements quand tu tournes le téléphone.',
      ],
    },
    {
      id: 'travel-dock',
      title: 'Du bout du doigt',
      android: [
        'Quand tu recherches une mise à jour, tu vois la vérification en cours et son résultat.',
      ],
      ios: ['Le point bleu reste visible à l’arrêt. Si le signal faiblit, la carte te le dit.'],
      lines: [
        'Fais glisser ton doigt sur la barre du bas pour passer de la carte aux horaires, aux favoris ou aux transports.',
        'Les boutons M2, M3 et M4 restent en place quand tu changes de ligne.',
        'Dans un tunnel, les voyageurs du même trajet peuvent s’entraider entre iPhone et Android. Active l’aide avant de perdre le réseau.',
      ],
    },
    {
      id: 'travel-together',
      title: 'Plus simple en chemin',
      android: [
        'En bas de l’écran, passe de la carte aux horaires, aux favoris et aux filtres de transport.',
      ],
      lines: [
        'Dans les paramètres, active « Aide entre voyageurs » pour ton prochain trajet. Tu peux arrêter le partage quand tu veux.',
        'La boussole tourne plus doucement avec toi, même quand tu passes le nord.',
        'La carte suit le mode sombre de ton téléphone.',
      ],
    },
    {
      id: 'map-signals',
      title: 'La carte en direct',
      lines: [
        'La carte affiche les bus et trams du TEC qui ont envoyé une position récente. Les autres restent dans les horaires.',
        'Deux véhicules au même endroit ? Touche leurs numéros pour choisir celui que tu veux suivre.',
        'Touche la boussole pour tourner la carte dans le sens de ton trajet. Touche-la à nouveau pour remettre le nord en haut.',
        'Les arrêts sont plus faciles à repérer et tu peux faire défiler les panneaux jusqu’en bas.',
        'Tu peux revoir le tutoriel à tout moment dans les paramètres.',
      ],
    },
    {
      id: 'networks',
      title: 'La carte et les arrêts',
      lines: ['Retrouve les départs de la SNCB, du TEC, de la STIB et de De Lijn dans une seule appli.'],
    },
  ],
} as const

export function guideFor(platform: 'ios' | 'android') {
  return {
    ...riderGuide,
    notes: riderGuide.notes.map(({ id, title, lines, ...edition }) => ({
      id,
      title,
      lines: [
        ...(platform === 'android' && 'android' in edition ? edition.android : []),
        ...(platform === 'ios' && 'ios' in edition ? edition.ios : []),
        ...lines,
      ],
    })),
  }
}

export function releaseText(catalog: Record<string, readonly [string, string, string]>) {
  return (
    ['Français', 'Nederlands', 'Deutsch', 'English']
      .map((locale, i) => {
        const translate = (s: string) => (i === 0 ? s : catalog[s][i - 1])
        return [
          '### ' + locale,
          '',
          ...guideFor('android').notes[0].lines.map((key) => '- ' + translate(key)),
        ].join('\n')
      })
      .join('\n\n') + '\n'
  )
}
