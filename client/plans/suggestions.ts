import type { SearchAutocompleteResult } from 'apple-mapkit'
import { inBelgium, normalize } from '../../shared/geo'

export async function suggestions(
  query: string,
  city: string,
  signal: AbortSignal,
  complete: (text: string) => Promise<{ results: SearchAutocompleteResult[] }>,
) {
  async function find(text: string) {
    signal.throwIfAborted()
    const { results } = await complete(text)
    signal.throwIfAborted()
    return results
      .filter(
        (r) =>
          r.displayLines?.[0] &&
          (!r.coordinate || inBelgium([r.coordinate.longitude, r.coordinate.latitude])),
      )
      .slice(0, 5)
  }
  const matches = await find(query)
  // Apple sometimes only resolves a venue with its municipality. Retry once
  // with the public city that the search map opened on, never a phone fix.
  if (matches.length || query.length < 4 || normalize(query).includes(normalize(city))) return matches
  return find(query + ' ' + city)
}
