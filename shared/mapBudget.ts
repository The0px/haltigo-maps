// An extra day at the edges covers 31-day billing periods across time zones.
// Google Cloud also limits each API per Pacific calendar day. These rolling
// limits keep working across local midnight and Android or web upgrades.
export const mapLimits = {
  map: { device: [30, 375], server: [90, 1350] },
  directions: { device: [40, 500], server: [80, 1500] },
  search: { device: [80, 900], server: [150, 3000] },
} as const
export type MapUse = keyof typeof mapLimits
export const mapDay = 86_400_000
export const mapWindow = 32 * mapDay
export type MapCount = { day: number; rolling: number }

export function withinMapBudget(service: MapUse, side: 'device' | 'server', count: MapCount) {
  const [daily, maximum] = mapLimits[service][side]
  return count.day < daily && count.rolling < maximum
}
