import { test, expect, describe } from 'bun:test'
import { generateVAPIDKeys, type PushSubscription } from 'web-push'
import { createECDH, randomBytes, createDecipheriv, hkdfSync } from 'node:crypto'
import { mkdtempSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { importJWK, jwtVerify } from 'jose'
import { PushService } from '../server/push'
import { parseSubscription, webPushSender, type SendResult } from '../server/webPush'
import { decideStop, startCursor } from '../server/stopAlerts'
import { identifyRide, testDelay, type PushMessage } from '../shared/notifications'
import { decodeKey } from '../client/push'
import { Timetable, type Visit } from '../shared/metro'
import { at, day, feeds, network, ride, tt, vehicle, visit } from './network'

const leernes = visit('Leernes'),
  paradis = visit('Paradis'),
  fontaine = ride.to
const origin = 'https://mytec.example.org'
const receiver = createECDH('prime256v1')
receiver.generateKeys()
const target: PushSubscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/random-token:abcdefghijk',
  keys: {
    p256dh: receiver.getPublicKey().toString('base64url'),
    auth: randomBytes(16).toString('base64url'),
  },
}
function setup(path = ':memory:') {
  let now = ride.from.departure
  let data = feeds(now)
  const messages: PushMessage[] = []
  let hits = 0
  let outcome: SendResult = 'sent'
  const start = {
    action: 'start',
    ride: identifyRide(ride),
    subscription: target,
    mode: 'all',
    id: crypto.randomUUID(),
  }
  function create() {
    return new PushService(
      path,
      origin,
      async () => {
        hits++
        return new Timetable(network, data, now)
      },
      async (_s, m, ttl) => {
        expect(ttl).toBeGreaterThan(0)
        messages.push(m)
        return outcome
      },
      () => now,
    )
  }
  let server = create()
  return {
    messages,
    start,
    get server() {
      return server
    },
    get hits() {
      return hits
    },
    at(time: number, stop?: Visit) {
      now = time
      data = feeds(now)
      if (stop) data.vehicles.items.push({ ...vehicle(stop), time })
      return data
    },
    outcome(value: SendResult) {
      outcome = value
    },
    status: () => server.handle({ action: 'status', id: start.id }),
    restart() {
      server.close()
      server = create()
    },
  }
}
describe('Alertes même écran verrouillé', () => {
  test('deux téléphones suivent la même course dans des langues distinctes sans croiser leurs alertes', async () => {
    const nl = setup(),
      de = setup()
    await Promise.all([
      nl.server.handle({ ...nl.start, language: 'nl' }),
      de.server.handle({ ...de.start, language: 'de' }),
    ])
    for (const s of [nl, de]) s.at(leernes.arrival, leernes)
    await Promise.all([nl.server.tick(), de.server.tick()])
    expect(nl.messages.at(-1)).toMatchObject({
      language: 'nl',
      title: 'M2 · Leernes',
      body: 'Volgende halte, Paradis.',
    })
    expect(de.messages.at(-1)).toMatchObject({
      language: 'de',
      title: 'M2 · Leernes',
      body: 'Nächste Haltestelle, Paradis.',
    })
    await nl.server.handle({ ...nl.start, language: 'de' })
    nl.at(fontaine.arrival, fontaine)
    await nl.server.tick()
    expect(nl.messages.at(-1)?.body).toContain('Steige hier aus')
    nl.server.close()
    de.server.close()
  })

  test('M2 de Waterloo à Fontaine sans GPS ni onglet, une notification par arrêt', async () => {
    const s = setup()
    expect(await s.server.handle(s.start)).toMatchObject({ active: { mode: 'all' } })
    for (const v of ride.run.visits.slice(ride.from.index, ride.to.index + 1)) {
      s.at(v.arrival, v)
      await Promise.all([s.server.tick(), s.server.tick()])
      await s.server.tick()
      expect(s.messages).toHaveLength(v.index - ride.from.index)
      if (v !== ride.from) expect(s.messages.at(-1)?.title).toBe('M2 · ' + v.station.name)
    }
    expect(s.messages.at(-3)?.body).toContain('Paradis')
    expect(s.messages.at(-2)?.body).toContain('Prépare-toi')
    expect(s.messages.at(-1)?.body).toContain('Descends ici')
    expect(await s.status()).toMatchObject({ active: null })
    const previous = s.hits
    await s.server.tick()
    expect(s.hits).toBe(previous)
  })
  test('sans position, les heures corrigées portent une mention explicite et ne font jamais descendre à tort', async () => {
    const s = setup()
    await s.server.handle(s.start)
    for (const time of [leernes.arrival, leernes.arrival + 90]) {
      const feed = s.at(time)
      feed.updates.items.push({
        date: day,
        trip: ride.run.trip.id,
        cancelled: false,
        delay: 90,
        stops: [],
      })
      await s.server.tick()
      if (time === leernes.arrival)
        expect(s.messages.some((n) => n.title.includes('Leernes'))).toBe(false)
    }
    expect(s.messages.at(-1)?.title).toBe('M2 · Leernes · Estimé')
    s.at(fontaine.arrival + 15)
    await s.server.tick()
    expect(s.messages.at(-1)?.title).toContain('Arrivée estimée')
    expect(s.messages.at(-1)?.body).not.toContain('Descends ici')
    expect(await s.status()).toMatchObject({ active: null })
  })
  test('une position fiable en retard bloque une annonce horaire prématurée et ajuste le prochain arrêt', async () => {
    const s = setup()
    await s.server.handle(s.start)
    s.at(leernes.arrival + 150, leernes)
    await s.server.tick()
    s.at(leernes.arrival + 200)
    await s.server.tick()
    expect(s.messages).toHaveLength(1)
    expect(s.messages[0].title).toBe('M2 · Leernes')
    s.at(paradis.arrival + 150)
    await s.server.tick()
    expect(s.messages.at(-1)?.title).toBe('M2 · Paradis · Estimé')
  })
  test('préalerte et arrivée uniquement, même si le flux saute le quai intermédiaire', async () => {
    const s = setup()
    await s.server.handle({ ...s.start, mode: 'arrival' })
    s.at(leernes.arrival, leernes)
    await s.server.tick()
    expect(s.messages).toHaveLength(0)
    const feed = s.at(paradis.arrival + 10)
    const track = tt.tracks[ride.run.trip.pattern]
    feed.vehicles.items = [
      {
        ...vehicle(paradis),
        status: 0,
        stop: fontaine.platform,
        coord: track.path.at(track.offsets[paradis.index] + 120),
      },
    ]
    await s.server.tick()
    expect(s.messages.at(-1)?.body).toContain('Prépare-toi')
    s.at(fontaine.arrival, fontaine)
    await s.server.tick()
    expect(s.messages).toHaveLength(2)
  })
  test('le trajet d’un seul arrêt reçoit aussi sa préalerte', () => {
    const short = { ...ride, from: paradis }
    const first = decideStop(tt, short, undefined, 'arrival', startCursor(short), fontaine.arrival - 30)
    expect(first.message?.body).toContain('Fontaine')
    expect(
      decideStop(tt, short, undefined, 'arrival', first, fontaine.arrival - 20).message,
    ).toBeUndefined()
    expect(decideStop(tt, short, undefined, 'arrival', first, fontaine.arrival).done).toBe(true)
  })
  test('une interstation de plusieurs minutes garde le rappel avant la descente', () => {
    const long = { ...ride, from: visit('Providence'), to: visit('De Cartier') }
    const start = startCursor(long)
    expect(
      decideStop(tt, long, undefined, 'arrival', start, long.to.arrival - 60).message,
    ).toBeUndefined()
    const alert = decideStop(tt, long, undefined, 'arrival', start, long.to.arrival - 33)
    expect(alert.message?.body).toContain('Prépare-toi à descendre à De Cartier')
    expect(
      decideStop(tt, long, undefined, 'arrival', alert, long.to.arrival - 21).message,
    ).toBeUndefined()
    expect(decideStop(tt, long, undefined, 'arrival', alert, long.to.arrival).message?.title).toContain(
      'Arrivée estimée',
    )
  })
  test('le déverrouillage puis la reprise du suivi à Leernes ne répètent pas la notification', async () => {
    const s = setup()
    await s.server.handle(s.start)
    s.at(leernes.arrival, leernes)
    await s.server.tick()
    const { id } = s.start
    const claim = (v: Visit) => s.server.handle({ action: 'claim', id, index: v.index })
    expect(s.messages).toHaveLength(1)
    expect(await claim(leernes)).toMatchObject({ display: false })
    await s.server.handle(s.start)
    expect(await claim(leernes)).toMatchObject({ display: false })
    s.at(paradis.arrival, paradis)
    expect(await claim(paradis)).toMatchObject({ display: true })
    await s.server.tick()
    expect(s.messages).toHaveLength(1)
    s.at(fontaine.arrival, fontaine)
    await s.server.tick()
    expect(await claim(fontaine)).toMatchObject({ display: false })
    expect(s.messages.map((m) => m.title)).toEqual(['M2 · Leernes', 'M2 · Fontaine'])
  })
  test('aucune reconduction après arrêt manuel, pas de doublon après relance du serveur', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'mytec-push-')), 'push.sqlite')
    const s = setup(path)
    expect(statSync(path).mode & 0o777).toBe(0o600)
    const pub = s.server.publicKey
    await s.server.handle(s.start)
    s.at(leernes.arrival, leernes)
    await s.server.tick()
    s.restart()
    expect(s.server.publicKey).toBe(pub)
    await s.server.tick()
    expect(s.messages).toHaveLength(1)
    await s.server.handle({ action: 'stop', id: s.start.id })
    s.at(fontaine.arrival, fontaine)
    await s.server.tick()
    expect(s.messages).toHaveLength(1)
    expect(await s.status()).toMatchObject({ active: null })
    s.server.close()
  })
  test('un seul trajet actif par téléphone, un ancien identifiant ne le coupe pas', async () => {
    const s = setup()
    await s.server.handle(s.start)
    const id = crypto.randomUUID()
    await s.server.handle({ ...s.start, id })
    await s.server.handle({ action: 'stop', id: s.start.id })
    expect(await s.status()).toMatchObject({ active: null })
    s.at(leernes.arrival, leernes)
    await s.server.tick()
    expect(s.messages).toHaveLength(1)
    expect(await s.server.handle({ action: 'claim', id, index: leernes.index })).toMatchObject({
      display: false,
    })
    s.at(paradis.arrival, paradis)
    expect(await s.server.handle({ action: 'claim', id, index: paradis.index })).toMatchObject({
      display: true,
    })
    await s.server.tick()
    expect(s.messages).toHaveLength(1)
    expect(await s.server.handle({ action: 'claim', id, index: fontaine.index })).toMatchObject({
      display: true,
    })
    expect(await s.server.handle({ action: 'status', id })).toMatchObject({ active: null })
  })
  test('arrêt sauté, interruption de service et expiration', async () => {
    const s = setup()
    await s.server.handle(s.start)
    const feed = s.at(leernes.arrival)
    feed.updates.items = [
      {
        date: day,
        trip: ride.run.trip.id,
        cancelled: false,
        stops: [{ stop: leernes.platform, state: 1 }],
      },
    ]
    await s.server.tick()
    expect(s.messages.some((m) => m.title.includes('Leernes'))).toBe(false)
    feed.updates.items[0].cancelled = true
    await s.server.tick()
    expect(s.messages.at(-1)?.title).toContain('supprimée')
    expect(await s.status()).toMatchObject({ active: null })
    s.at(ride.from.departure)
    await s.server.handle(s.start)
    s.at(fontaine.arrival + 1801)
    await s.server.tick()
    expect(await s.status()).toMatchObject({ active: null })
  })
  test('le serveur vérifie course, sens, date, horaires, mode et terminus au lieu de croire le navigateur', async () => {
    const s = setup()
    const { start } = s
    for (const p of [
      { id: 'short' },
      { mode: 'custom' },
      { ride: { ...start.ride, key: '__proto__' } },
      { ride: { ...start.ride, from: -1 } },
      { ride: { ...start.ride, to: start.ride.from } },
      { ride: { ...start.ride, to: 42 } },
      { ride: { ...start.ride, origin: 'inconnu' } },
      { ride: { ...start.ride, destination: 'inconnu' } },
    ])
      await expect(s.server.handle({ ...start, ...p })).rejects.toThrow()
    for (const time of [at('08:15'), fontaine.arrival + 180]) {
      s.at(time)
      await expect(s.server.handle(start)).rejects.toThrow('direct')
    }
    expect(await s.status()).toMatchObject({ active: null })
  })
  test('essai différé sans données personnelles ni appel TEC, une seule programmation', async () => {
    const s = setup()
    const test = { action: 'test', subscription: target, title: 'faux texte' }
    await s.server.handle(test)
    await expect(s.server.handle(test)).rejects.toThrow('essai')
    s.at(ride.from.departure + testDelay - 1)
    await s.server.tick()
    expect(s.messages).toHaveLength(0)
    s.at(ride.from.departure + testDelay)
    await s.server.tick()
    await s.server.tick()
    expect(s.messages).toHaveLength(1)
    expect(s.messages[0].test).toBe(true)
    expect(s.messages[0].title).not.toContain('faux')
    expect(s.hits).toBe(0)
  })
  test('reprise bornée sur panne temporaire, suppression si l’abonnement est refusé', async () => {
    const s = setup()
    await s.server.handle(s.start)
    s.at(leernes.arrival, leernes)
    s.outcome('retry')
    await s.server.tick()
    await s.server.tick()
    expect(s.messages).toHaveLength(1)
    s.at(leernes.arrival + 9, leernes)
    s.outcome('sent')
    await s.server.tick()
    expect(s.messages).toHaveLength(2)
    s.at(paradis.arrival, paradis)
    s.outcome('invalid')
    await s.server.tick()
    expect(await s.status()).toMatchObject({ active: null })
  })
})

describe('Web Push privé', () => {
  test('seules des souscriptions valides vers les passerelles connues sont acceptées', () => {
    for (const endpoint of [
      'http://fcm.googleapis.com/fcm/send/123456789012',
      'https://fcm.googleapis.com.attacker.test/fcm/send/123456789012',
      'https://user@fcm.googleapis.com/fcm/send/123456789012',
      'https://127.0.0.1/fcm/send/123456789012',
      'https://fcm.googleapis.com:8000/fcm/send/123456789012',
      'https://fcm.googleapis.com/fcm/send/123456789012?q=1',
      'https://fcm.googleapis.com/other/123456789012',
    ])
      expect(() => parseSubscription({ ...target, endpoint })).toThrow()
    for (const keys of [
      { auth: 'x' },
      { p256dh: 'abc' },
      { p256dh: Buffer.alloc(65, 4).toString('base64url') },
    ])
      expect(() => parseSubscription({ ...target, keys: { ...target.keys, ...keys } })).toThrow()
    expect(parseSubscription(target)).toEqual(target)
  })
  test('un destinataire de test déchiffre le message et vérifie la signature VAPID', async () => {
    const keys = generateVAPIDKeys()
    const msg = { title: 'M2 · Leernes', body: 'Prochain arrêt, Paradis.' }
    const send = webPushSender(keys, origin, async (url, init) => {
      expect(url).toBe(target.endpoint)
      expect(init.redirect).toBe('error')
      const headers = new Headers(init.headers)
      expect(headers.get('urgency')).toBe('high')
      expect(headers.get('ttl')).toBe('40')
      expect(headers.get('content-encoding')).toBe('aes128gcm')
      const key = Buffer.from(decodeKey(keys.publicKey))
      const pub = await importJWK(
        {
          kty: 'EC',
          crv: 'P-256',
          x: key.subarray(1, 33).toString('base64url'),
          y: key.subarray(33).toString('base64url'),
        },
        'ES256',
      )
      const jwt = headers.get('authorization')!.match(/t=([^, ]+)/)![1]
      const { payload } = await jwtVerify(jwt, pub, { audience: new URL(url).origin })
      expect(payload.sub).toBe(origin)
      const content = Buffer.from(init.body as Uint8Array)
      expect(content.includes('Leernes')).toBe(false)
      const salt = content.subarray(0, 16),
        serverPoint = content.subarray(21, 21 + content[20])
      const secret = receiver.computeSecret(serverPoint)
      const info = Buffer.concat([
        Buffer.from('WebPush: info\x00'),
        receiver.getPublicKey(),
        serverPoint,
      ])
      const ikm = Buffer.from(
        hkdfSync('sha256', secret, Buffer.from(target.keys.auth, 'base64url'), info, 32),
      )
      const aes = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\x00', 16))
      const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\x00', 12))
      const decrypt = createDecipheriv('aes-128-gcm', aes, nonce)
      decrypt.setAuthTag(content.subarray(-16))
      const clear = Buffer.concat([
        decrypt.update(content.subarray(21 + content[20], -16)),
        decrypt.final(),
      ])
      expect(JSON.parse(clear.subarray(0, -1).toString())).toEqual(msg)
      return new Response(null, { status: 201 })
    })
    expect(await send(target, msg, 40)).toBe('sent')
    for (const status of [301, 404, 410, 429, 503]) {
      const sender = webPushSender(keys, origin, async () => new Response(null, { status }))
      expect(await sender(target, msg, 40)).toBe(status === 429 || status === 503 ? 'retry' : 'invalid')
    }
  })
})
