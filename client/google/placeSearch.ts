/// <reference types="google.maps" />
import { transitBounds } from '../../shared/geo'

type Places = Pick<
  google.maps.PlacesLibrary,
  'PlaceSearchElement' | 'PlaceTextSearchRequestElement' | 'PlaceNameElement' | 'PlaceAddressElement'
>

// The Places UI Kit reads exactly two top-level slots. Finish the content
// configuration before attaching the request so it triggers a single search.
export function placeList(places: Places, query: string) {
  const list = new places.PlaceSearchElement({ selectable: true, orientation: 'VERTICAL' })
  const request = new places.PlaceTextSearchRequestElement({
    textQuery: query,
    maxResultCount: 4,
    locationRestriction: transitBounds,
  })
  const content = list.ownerDocument.createElement('template')
  content.slot = 'details-item'
  content.content.append(new places.PlaceNameElement(), new places.PlaceAddressElement())
  list.append(request, content)
  return list
}
