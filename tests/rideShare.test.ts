import { expect, test } from 'bun:test'
import { RideShare } from '../server/rideShare'
import { RequestBudget } from '../server/access'

const a = { room: 'a'.repeat(64), member: 'b'.repeat(32) }
const b = { ...a, member: 'c'.repeat(32) }
const c = { ...a, member: 'd'.repeat(32) }
const at = 2000
test('deux téléphones proches ne reçoivent jamais leur propre signal ni un identifiant', () => {
  const server = new RideShare()
  const send = server.exchange({ ...a, step: 193, at }, at).body
  expect(send.key).toMatch(/^[a-f0-9]{64}$/)
  expect(send.hint).toBeUndefined()
  expect(server.exchange(b, at).body.hint).toBeUndefined()
  expect(server.exchange({ ...b, step: 192, at }, at).body).toEqual({
    key: send.key,
    hint: { step: 193, at },
  })
  const result = server.exchange(a, at + 4).body
  expect(result.hint).toEqual({ step: 192, at })
  expect(JSON.stringify(result)).not.toContain(a.room)
  expect(JSON.stringify(result)).not.toContain(b.member)
  expect(server.exchange(c, at + 8).body.hint?.step).toBe(193)
  expect(server.exchange({ ...a, leave: true }, at + 9)).toEqual({ status: 200, body: {} })
  expect(server.exchange(b, at + 10).body.hint).toBeUndefined()
  expect(server.exchange(c, at + 11).body.hint).toBeUndefined()
})
test('un autre véhicule, des signaux incompatibles ou périmés n’apportent aucune correction', () => {
  const server = new RideShare()
  const key = server.exchange({ ...a, step: 300, at }, at).body.key
  const other = server.exchange({ ...a, room: '4'.repeat(64) }, at)
  expect(other.body.key).not.toBe(key)
  expect(other.body.hint).toBeUndefined()
  expect(server.exchange({ ...b, step: 400, at }, at).body.hint).toBeUndefined()
  expect(server.exchange(c, at).body.hint).toBeUndefined()
  expect(server.exchange({ ...a, step: 470, at: at + 2 }, at + 2).status).toBe(400)
  expect(server.exchange({ ...a, step: 301, at }, at + 11).body.hint).toBeUndefined()
  expect(server.exchange(c, at + 19).body.hint).toBeUndefined()
  server.expire(at + 120)
  expect(server.exchange({ ...a, step: 260, at: at + 120 }, at + 120).body.hint).toBeUndefined()
  expect(server.exchange(b, at + 120).body.hint).toBeUndefined()
  expect(server.exchange(c, at + 120).body.key).toBe(key)
  expect(new RideShare().exchange(a, at).body.key).not.toBe(key)
})
test('la progression partagée expire même si un appareil réémet la même mesure', () => {
  const s = new RideShare()
  s.exchange({ ...b, step: 128, at }, at)
  s.exchange({ ...a, step: 130, at }, at)
  expect(s.exchange({ ...b, step: 128, at }, at + 17).body.hint).toEqual({ step: 130, at })
  expect(s.exchange(a, at + 19).body.hint).toBeUndefined()
  s.exchange({ ...b, step: 150, at: at + 30 }, at + 30)
  expect(s.exchange(a, at + 31).body.hint?.step).toBe(150)
  s.exchange({ ...b, step: 158, at: at + 95 }, at + 95)
  expect(s.exchange(a, at + 96).body.hint).toBeUndefined()
})
test('le serveur refuse les champs personnels, timestamps hors plage et requêtes excessives', () => {
  const server = new RideShare()
  for (const data of [
    null,
    [],
    {},
    { ...a, coord: [0, 0] },
    { ...a, service: 'M2' },
    { ...a, room: 'x' },
    { ...b, member: 0 },
    { ...a, at },
    { ...b, step: 64 },
    { ...a, step: 0, at: at - 19 },
    { ...b, step: 0, at: at + 5 },
    { ...b, step: -1, at },
    { ...b, step: 0.5, at },
    { ...b, step: 512 * 64, at },
    { ...a, at, step: 0, leave: true },
  ])
    expect(server.exchange(data, at)).toEqual({ status: 400, body: {} })
  const budget = new RequestBudget()
  for (let i = 0; i < 72; i++) expect(budget.allows('/api/ride-share', 'a', 1000)).toBeTrue()
  expect(budget.allows('/api/ride-share', 'a', 1000)).toBeFalse()
  expect(budget.allows('/api/transit', 'a', 1000)).toBeTrue()
  for (let i = 0; i < 48; i++)
    expect(
      server.exchange({ ...a, member: i.toString(16).padStart(32, '0'), step: 2, at }, at).status,
    ).toBe(200)
  expect(server.exchange({ ...b, step: 2, at }, at).status).toBe(429)
  expect(server.exchange({ ...b, step: 2, at: at + 101 }, at + 101).status).toBe(200)
})
