import { createHmac, randomBytes } from 'node:crypto'

// One point per participant, in stop-sequence space. No accounts,
// coordinates, platform IDs, destinations or service references.
type Sample = { step: number; at: number }
type Presence = Sample & { seen: number }
type Room = Map<string, Presence>
const lifetime = 90
const fresh = 18
const maxRooms = 512
const maxMembers = 48
const fields = new Set(['room', 'member', 'step', 'at', 'leave'])
type Input = { room: string; member: string; step?: number; at?: number; leave?: true }
function valid(value: unknown, now: number): value is Input {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !fields.has(k))
  )
    return false
  const p = value as Input
  if (
    typeof p.room !== 'string' ||
    !/^[0-9a-f]{64}$/.test(p.room) ||
    typeof p.member !== 'string' ||
    !/^[0-9a-f]{32}$/.test(p.member)
  )
    return false
  if (p.leave !== undefined && p.leave !== true) return false
  if (p.step === undefined) return p.at === undefined
  return (
    !p.leave &&
    Number.isInteger(p.step) &&
    p.step >= 0 &&
    p.step <= 511 * 64 &&
    p.at !== undefined &&
    Number.isSafeInteger(p.at) &&
    p.at >= now - fresh &&
    p.at <= now + 3
  )
}

// A lone signal is only returned to another recent contributor nearby.
// Without such a reference, require agreement between independent senders.
// Do not average conflicting observations or reveal individual responses.
function estimate(members: Room, member: string, now: number): Sample | undefined {
  const prior = members.get(member)
  const peers: Sample[] = []
  for (const [id, p] of members) {
    if (id === member || now - p.at > fresh || p.at > now + 3) continue
    if (prior && Math.abs(p.step - prior.step) > 32 + Math.abs(p.at - prior.at) * 3) continue
    peers.push(p)
  }
  if (!peers.length || (!prior && peers.length < 2)) return
  peers.sort((a, b) => a.step - b.step)
  const mid = peers[peers.length >> 1].step
  const close = peers.filter((p) => Math.abs(p.step - mid) <= 16)
  if (2 * close.length <= peers.length) return
  return {
    step: Math.round(close.reduce((n, p) => n + p.step, 0) / close.length),
    at: Math.min(...close.map((p) => p.at)),
  }
}

export class RideShare {
  private rooms = new Map<string, Room>()
  private secret = randomBytes(32)
  private nextExpiry = 0
  expire(now: number) {
    for (const [key, room] of this.rooms) {
      for (const [id, p] of room)
        if (now - p.at > lifetime || now - p.seen > lifetime || p.at > now + 3) room.delete(id)
      if (!room.size) this.rooms.delete(key)
    }
    this.nextExpiry = now + 5
  }
  exchange(input: unknown, now: number): { status: number; body: { key?: string; hint?: Sample } } {
    const reject = (status: number) => ({ status, body: {} })
    if (!valid(input, now)) return reject(400)
    if (now >= this.nextExpiry) this.expire(now)
    const { room, member, step, at } = input
    const entries = this.rooms.get(room) ?? new Map<string, Presence>()
    if (input.leave) {
      entries.delete(member)
      if (!entries.size) this.rooms.delete(room)
      return reject(200)
    }
    const last = entries.get(member)
    if (last && now - last.at > lifetime) entries.delete(member)
    if (step !== undefined && at !== undefined) {
      if (
        (!entries.has(member) && entries.size >= maxMembers) ||
        (!entries.size && this.rooms.size >= maxRooms)
      )
        return reject(429)
      if (!last || at > last.at) {
        if (
          last &&
          now - last.at <= lifetime &&
          (step < last.step - 12 || step > last.step + 32 + (at - last.at) * 3)
        )
          return reject(400)
        entries.set(member, { step, at, seen: now })
        this.rooms.set(room, entries)
      }
    }
    // Derive the same temporary BLE secret after a brief radio blackout,
    // without retaining inactive rides or persisting any key on disk.
    const key = createHmac('sha256', this.secret)
      .update('haltigo/ride/1/' + room)
      .digest('hex')
    const hint = estimate(entries, member, now)
    return { status: 200, body: { key, ...(hint ? { hint } : {}) } }
  }
}
