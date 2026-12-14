import { describe, expect, test } from 'bun:test'
import { exportPKCS8, generateKeyPair, jwtVerify } from 'jose'
import { AppleMaps, appleConfig, nearbyStreet, plansHeaders } from '../server/appleMaps'
import { RequestBudget } from '../server/access'
import { stationEntrances, accessPoints } from '../shared/stationAccess'
import { nextTrams, plansPath } from '../shared/plans'
import { move } from '../shared/geo'
import { Timetable } from '../shared/metro'
import type { Coord } from '../shared/types'
import { stationSequence } from '../client/map/visit'
import { footPoint, entryAt } from '../client/city/access'
import { network, station, morning, tt, day, feeds } from './network'

const waterloo = station('Waterloo')
const request = { station: waterloo.id }
const at = stationEntrances(waterloo.id)[0]
const road = ([longitude, latitude]: Coord, countryCode = 'BE') => ({
  countryCode,
  coordinate: { longitude, latitude },
  structuredAddress: { thoroughfare: 'Voie de test' },
})

describe('Station et prochains trams', () => {
  test('M2 vers Fontaine, le plan 3D suit une seule variante de la ligne', () => {
    const chosen = stationSequence(tt, station('Gilly').coord, 'M2', waterloo.id)!
    expect(chosen.line).toBe('M2')
    const names = chosen.stops.slice(chosen.index).map((s) => s.name)
    expect(names.slice(0, 3)).toEqual(['Waterloo', 'Palais', 'Piges'])
    expect(names.indexOf('Leernes')).toBeLessThan(names.indexOf('Fontaine'))
    expect(names).not.toContain('Gilly')
    const other = stationSequence(tt, station('Gilly').coord, 'M4', station('Fontaine').id)!
    expect(other.stops[other.index].name).toBe('Gilly')
    expect(stationSequence(tt, waterloo.coord, 'absente')).toBeUndefined()
    const north = stationSequence(tt, station('Bruyerre').coord, 'M3')!
    expect(north.stops.map((s) => s.name)).not.toContain('City Nord')
  })
  test('les entrées restent distinctes des quais et le dernier mètre garde son cap', () => {
    const known = Object.values(network.stations).filter((s) => stationEntrances(s.id).length > 0)
    expect(known.length).toBeGreaterThanOrEqual(11)
    expect(known.flatMap((s) => stationEntrances(s.id)).length).toBeGreaterThanOrEqual(17)
    for (const s of known) {
      for (const entrance of stationEntrances(s.id)) expect(footPoint(s, entrance)).toEqual(entrance)
    }
    const fontaine = station('Fontaine')
    expect(entryAt(fontaine.id, stationEntrances(fontaine.id)[0])).toBeUndefined()
    expect(entryAt(waterloo.id, at)).toBeDefined()
    expect(accessPoints(station('Leernes'))).toEqual([station('Leernes').coord])
    expect(plansPath('id&station=x', 'M2')).toBe('/plans.html?station=id%26station%3Dx&line=M2')
  })
  test('le plan conserve le filtre et annonce une suppression sur le même horaire', () => {
    const rows = nextTrams(tt, waterloo, morning, 'M2')
    expect(rows).toHaveLength(4)
    expect(rows.every((p) => p.line === 'M2')).toBeTrue()
    const service = tt.nextAt(waterloo.id, morning, 'M2').find((d) => d.visit.board)!
    const feed = feeds()
    feed.updates.items.push({ trip: service.run.trip.id, date: day, cancelled: true, stops: [] })
    const timetable = new Timetable(network, feed, morning)
    expect(nextTrams(timetable, waterloo, morning, 'M2')[0].cancelled).toBeTrue()
    expect(nextTrams(tt, waterloo, morning, 'absente')).toEqual([])
  })
})

async function keys() {
  const { publicKey, privateKey } = await generateKeyPair('ES256', { extractable: true })
  const env = {
    APPLE_MAPS_KEY_BASE64: (await exportPKCS8(privateKey))
      .split('\n')
      .filter((l) => !l.startsWith('-'))
      .join(''),
    APPLE_MAPS_TEAM_ID: 'A123456789',
    APPLE_MAPS_KEY_ID: 'B123456789',
  }
  const config = appleConfig(env, 'https://tram.example.org')!
  return { publicKey, config }
}
describe('Plan d’accès limité aux arrêts TEC', () => {
  test('jetons distincts, signés et courts, une seule ouverture serveur pour plusieurs entrées', async () => {
    const { publicKey, config } = await keys()
    const clock = morning * 1000
    const paths: string[] = []
    const service = new AppleMaps(
      config,
      async (url, init) => {
        paths.push(url.pathname)
        expect(url.origin).toBe('https://maps-api.apple.com')
        expect(init.redirect).toBe('error')
        const auth = new Headers(init.headers).get('authorization')!.slice(7)
        if (url.pathname === '/v1/token') {
          const { payload } = await jwtVerify(auth, publicKey, { currentDate: new Date(clock) })
          expect(payload.scope).toBe('server_api')
          expect(payload.origin).toBeUndefined()
          return Response.json({ accessToken: 'test-session', expiresInSeconds: 120 })
        }
        expect(auth).toBe('test-session')
        expect(url.searchParams.get('lang')).toBe('fr-BE')
        expect(stationEntrances(waterloo.id).map(([x, y]) => y + ',' + x)).toContain(
          url.searchParams.get('loc')!,
        )
        const [lat, lon] = url.searchParams.get('loc')!.split(',').map(Number)
        return Response.json({ results: [road([lon, lat])] })
      },
      () => clock,
    )
    const session = await service.handle(request, network.stations)
    const { payload } = await jwtVerify(session.token!, publicKey, { currentDate: new Date(clock) })
    expect(payload).toMatchObject({ scope: 'mapkit_js', origin: 'tram.example.org', exp: morning + 600 })
    expect(JSON.stringify(session).includes('PRIVATE KEY')).toBeFalse()
    expect(await service.handle({ search: true }, network.stations)).toEqual({ token: session.token! })
    expect(paths).toEqual([])
    const result = await Promise.all(
      [0, 1].map((entry) => service.handle({ ...request, entry }, network.stations)),
    )
    expect(result).toEqual([{ street: 'Voie de test' }, { street: 'Voie de test' }])
    expect(paths).toEqual(['/v1/token', '/v1/reverseGeocode', '/v1/reverseGeocode'])
  })
  test('aucun géocodage libre, coordonnées téléphoniques ou appel pour un accès inconnu', async () => {
    let calls = 0
    const service = new AppleMaps(undefined, async () => {
      calls++
      return Response.json({})
    })
    for (const input of [
      {},
      { station: 'constructor' },
      { search: true, query: 'Bruxelles-Midi' },
      { search: true, station: waterloo.id },
      { search: true, coord: at },
      { search: 'true' },
      { ...request, coord: at },
      { ...request, entry: 3 },
      { ...request, entry: -1 },
      { ...request, entry: '1' },
      { ...request, entry: null },
    ])
      await expect(service.handle(input, network.stations)).rejects.toMatchObject({ status: 400 })
    await expect(service.handle(request, network.stations)).rejects.toMatchObject({ status: 503 })
    await expect(service.handle({ search: true }, network.stations)).rejects.toMatchObject({
      status: 503,
    })
    expect(calls).toBe(0)
    expect(appleConfig({})).toBeUndefined()
    expect(plansHeaders['Permissions-Policy']).toContain('geolocation=()')
    expect(plansHeaders['Content-Security-Policy']).not.toContain('unsafe-eval')
  })
  test('une rue est retenue uniquement à proximité immédiate en Belgique', () => {
    expect(nearbyStreet([road(move(at, 20, 160)), road(at, 'FR'), null, {}], at)).toBeNull()
    expect(nearbyStreet([road(move(at, 20, 25))], at)).toBe('Voie de test')
  })
  test('limites par visiteur et par instance, renouvellement après la fenêtre', async () => {
    const budget = new RequestBudget()
    for (let i = 0; i < 15; i++) expect(budget.allows('/api/plans', 'one', 500)).toBeTrue()
    expect(budget.allows('/api/plans', 'one', 501)).toBeFalse()
    expect(budget.allows('/api/passages', 'one', 501)).toBeTrue()
    expect(budget.allows('/api/plans', 'two', 501)).toBeTrue()
    const { config } = await keys()
    let clock = morning * 1000,
      calls = 0
    const service = new AppleMaps(
      config,
      async (url) => {
        calls++
        return Response.json(
          url.pathname === '/v1/token' ? { accessToken: 'one', expiresInSeconds: 600 } : { results: [] },
        )
      },
      () => clock,
    )
    const lookup = () => service.handle({ ...request, entry: 0 }, network.stations)
    for (let i = 0; i < 11; i++) await lookup()
    await expect(lookup()).rejects.toMatchObject({ status: 429 })
    expect(calls).toBe(12)
    clock += 60001
    expect(await lookup()).toEqual({ street: null })
  })
})
