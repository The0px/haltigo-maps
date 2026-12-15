import type { LineInfo, Operator } from '../../shared/transit'
import { clamp } from '../../shared/geo'

// Stylised examples of each Belgian fleet. An operator and route type
// identify a family, not the serial number or exact consist in service.
type Kind = 'bus' | 'tram' | 'metro' | 'train'
export type Stock = {
  kind: Kind
  body: string
  skirt: string
  trim: string
  nose: string
  doors: string
  count: number
  unit: number
  width: number
  height: number
  taper: number
  double?: boolean
}
function bus(body: string, trim: string, skirt: string, nose = body): Stock {
  return {
    kind: 'bus',
    body,
    trim,
    skirt,
    nose,
    doors: '#283441',
    count: 1,
    unit: 12.1,
    width: 2.59,
    height: 3.06,
    taper: 0.43,
  }
}
const silver = '#ccd3d9',
  milk = '#fbfaf3',
  gold = '#c79850',
  slate = '#414957',
  yellow = '#ffcb0b'
const rail = {
  kind: 'train',
  skirt: '#224883',
  nose: '#ffcf08',
  trim: '#2574ba',
  doors: '#df3435',
  count: 3,
  unit: 24.6,
  width: 3.02,
  height: 4.39,
  taper: 2.8,
} as const
const street = { kind: 'tram', count: 5, unit: 6.62, width: 2.52, height: 3.23 } as const
export const stock = {
  tecBus: bus('#ffcf08', '#ea282d', '#f6ad00'),
  stibBus: bus(silver, '#f97725', '#798593', '#dedfdc'),
  lijnBus: bus(milk, '#ffcb00', '#545964'),
  railBus: bus(milk, '#f7cb0f', '#28649d', '#297cc1'),
  bn: {
    kind: 'metro',
    body: yellow,
    skirt: yellow,
    nose: yellow,
    trim: '#d92f2d',
    doors: '#283441',
    count: 2,
    unit: 11.6,
    width: 3.66,
    height: 4.34,
    taper: 1.55,
  },
  urbos: {
    ...street,
    count: 7,
    unit: 6.45,
    body: milk,
    skirt: '#46484d',
    trim: '#da2627',
    nose: milk,
    doors: '#272c31',
    taper: 1.48,
  },
  tng: {
    ...street,
    body: silver,
    skirt: '#615c60',
    trim: gold,
    nose: silver,
    doors: '#b3884d',
    taper: 1.69,
  },
  albatros: {
    ...street,
    body: milk,
    skirt: '#656972',
    trim: yellow,
    nose: milk,
    doors: '#303943',
    taper: 1.45,
  },
  brussels: {
    kind: 'metro',
    body: silver,
    skirt: slate,
    trim: gold,
    nose: '#d3d9df',
    doors: '#a9abb0',
    count: 6,
    unit: 15.6,
    width: 2.77,
    height: 3.49,
    taper: 1.54,
  },
  desiro: { ...rail, body: milk },
  intercity: {
    ...rail,
    body: '#d7dce0',
    trim: '#205e9d',
    count: 4,
    unit: 25.5,
    height: 4.72,
    double: true,
    nose: '#ffd01c',
  },
} satisfies Record<string, Stock>
export type Fleet = keyof typeof stock
const buses: Record<Operator, Fleet> = {
  tec: 'tecBus',
  delijn: 'lijnBus',
  stib: 'stibBus',
  sncb: 'railBus',
}
export function fleetFor(line: Pick<LineInfo, 'operator' | 'mode' | 'name'>): Fleet {
  if (line.mode === 'bus') return buses[line.operator]
  if (line.mode === 'train') return /^IC\b/i.test(line.name) ? 'intercity' : 'desiro'
  if (line.mode === 'metro') return line.operator === 'tec' ? 'bn' : 'brussels'
  return line.operator === 'tec' ? 'urbos' : line.operator === 'stib' ? 'tng' : 'albatros'
}
export const fleetZoom = 11.6
// Bound GPU work independently of the number of nearby reports. Overflow
// stays selectable as map pins, and off-screen vehicles use no model slots.
export const modelCapacity = 36
export function footprint(name: Fleet, zoom: number, phone: boolean, focus: boolean) {
  const def = stock[name]
  const long = def.kind === 'train' || name === 'brussels'
  const base = def.kind === 'bus' ? 56 : long ? 106 : 76
  const size = clamp(base + (zoom - 14.4) * (long ? 24 : 15), base * 0.58, base * 1.7)
  return size * (phone ? 0.87 : 1) * (focus ? 1.19 : 1)
}
