import { tr } from '../../shared/i18n'
const surface = 'https://geoportail.wallonie.be/catalogue/5a4c28fe-d30c-493e-861e-a80ebc703b64.html'
const relief =
  'https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM'

export function MapCredits() {
  return (
    <>
      <a href="https://www.mapbox.com/about/maps/" target="_blank" rel="noreferrer">
        © Mapbox
      </a>
      {' · '}
      <OsmCredits />
      {' · '}
      <a href="https://apps.mapbox.com/feedback/" target="_blank" rel="noreferrer">
        {tr('Améliorer la carte')}
      </a>
    </>
  )
}

export function CityCredits({ cab = false }: { cab?: boolean }) {
  return (
    <>
      <OsmCredits />
      {' · '}
      <a href={surface} target="_blank" rel="noreferrer" title="Service public de Wallonie">
        SPW
      </a>
      {cab && (
        <>
          {' · '}
          <a href={relief} target="_blank" rel="noreferrer">
            Copernicus
          </a>
        </>
      )}
    </>
  )
}

export function CitySources() {
  return (
    <>
      <p>
        {tr(
          'Quand Mapbox Standard est disponible, la carte et la marche partagent sa vue 3D. Le plan local et la cabine utilisent les bâtiments de Haltigo Maps. Le tracé des voies, les tunnels, les viaducs et les contours des bâtiments viennent d’OpenStreetMap. Les quais, la cabine, les couleurs des façades et les monuments sont des reconstitutions. Le mouvement suit la position disponible ou les horaires en aperçu.',
        )}
      </p>
      <p>
        {tr(
          'Haltigo Maps estime les hauteurs et les pentes des toits à partir des données du Service public de Wallonie. Les corniches et les pieds de façade du',
        )}{' '}
        <a
          href="https://geoportail.wallonie.be/catalogue/b795de68-726c-4bdf-a62a-a42686aa5b6f.html"
          target="_blank"
          rel="noreferrer"
        >
          PICC
        </a>{' '}
        {tr('sont croisés avec les modèles numériques de')}{' '}
        <a href={surface} target="_blank" rel="noreferrer">
          {tr('surface')}
        </a>{' '}
        {tr('et de')}{' '}
        <a
          href="https://geoportail.wallonie.be/catalogue/a004e570-99d6-4fe5-b83d-49b774409278.html"
          target="_blank"
          rel="noreferrer"
        >
          {tr('terrain')}
        </a>{' '}
        {tr('2021–2022, adaptés sous licence')}{' '}
        <a href="https://creativecommons.org/licenses/by/4.0/deed.fr" target="_blank" rel="noreferrer">
          CC BY 4.0
        </a>
        {tr('. Là où les données manquent, les volumes sont approximatifs.')}
      </p>
      <p>
        {tr(
          'À pied, Haltigo Maps privilégie les chemins et passages piétons cartographiés. Pour le calcul local, les bords de voirie du PICC aident à estimer la position du trottoir. Si elle reste inconnue, le tracé peut suivre l’axe de la rue. Fie-toi aux aménagements sur place pour traverser.',
        )}
      </p>
      <p>
        {tr(
          'Haltigo Maps utilise les outils libres Earcut et Maki de Mapbox pour les surfaces 3D et les pictogrammes des stations. Pour la recherche locale, Haltigo Maps associe les rues et lieux publics d’OpenStreetMap aux abréviations de Mapbox et à un classement adapté de Carmen.',
        )}
      </p>
      <p>
        {tr('Le relief à l’horizon de la cabine provient du modèle')}{' '}
        <a href={relief} target="_blank" rel="noreferrer">
          Copernicus DEM
        </a>{' '}
        {tr('simplifié.')}{' '}
        <span lang="en">
          Produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH
          2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
        </span>
      </p>
    </>
  )
}

export function FreeMapCredits({ children }: { children: import('react').ReactNode }) {
  return (
    <>
      <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">
        OpenFreeMap
      </a>{' '}
      ·{' '}
      <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">
        OpenMapTiles
      </a>{' '}
      · {children}
    </>
  )
}

export function OsmCredits() {
  return (
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
      © OpenStreetMap
    </a>
  )
}
