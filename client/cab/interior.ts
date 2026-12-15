import { clamp } from '../../shared/geo'
import type { Batch } from '../city/batch'
import { place, point, type Frame, type Vec } from '../city/space'
import { alloy, disc, enamel, front, graphite, sides, trim, tube } from './fittings'
import type { Stock } from '../../shared/fleet'
import { fleetDesk } from './fleetDesk'
import { partition } from './saloon'
export { passengerCar } from './saloon'

const rim = '#75808d'
const basalt = '#414955'
const glass = '#0c141e'
const shoulder = 0.665
const sideWall = 1.174
const floor = -1.406
const roof = 0.746
const angle = 41
const wing = (sideWall - shoulder) / Math.cos((angle * Math.PI) / 180)
const retreat = wing * Math.sin((angle * Math.PI) / 180)

// Frame the view around the eye, not the top-left of a full-size canvas.
// LCD proportions vary within a small range so the line and stop stay
// legible when the phone rotates or the bottom sheet changes height.
export function cabLayout(width: number, height: number, fov: number) {
  const scale = Math.tan((fov * Math.PI) / 360)
  const distance = clamp(0.98 / ((scale * width) / height), 0.876, 1.116)
  const h = scale * distance,
    w = (h * width) / height
  const screenW = Math.min(0.413, w * 0.987, h * 0.793)
  const screenH = Math.min(h * 0.305, screenW * 0.52, 0.211)
  const centerY = -h * (height < 350 ? 0.601 : 0.645)
  const top = centerY + screenH / 2 + Math.min(0.058, 0.093 * h)
  const bottom = centerY - screenH / 2 - Math.min(0.081, 0.134 * h)
  const mirrorW = clamp(w * 0.437, 0.217, 0.34)
  const mirrorH = mirrorW / 3.3
  const mirrorY = Math.min(roof - 0.159, h * (width < 724 ? 0.6 : 0.732))
  return { distance, w, h, top, bottom, roof, centerY, screenW, screenH, mirrorW, mirrorH, mirrorY }
}
export type CabLayout = ReturnType<typeof cabLayout>

function pressureGauge(g: Batch, f: Frame, x: number, y: number, r: number, side: number) {
  trim(
    g,
    f,
    x,
    y,
    r * 2.35,
    r * 2.35,
    0.007,
    [
      [0, -0.001, basalt],
      [0.004, -0.009, graphite],
      [0.007, -0.009, glass],
    ],
    '#eceae1',
  )
  const tick = (a: number, l: number, d = -0.012) =>
    point(f, x + Math.sin(a) * l * r, y + Math.cos(a) * l * r, d)
  for (let i = -12; i <= 12; i++) {
    const a = i * 0.19,
      t = i % 3 ? 0.85 : 0.69
    g.quad(
      tick(a - 0.021, 0.941),
      tick(a + 0.021, 0.941),
      tick(a + 0.014, t),
      tick(a - 0.014, t),
      i > 8 ? '#d24b37' : graphite,
    )
  }
  g.triangle(
    tick(-1, 0.11, -0.014),
    tick(1.81, 0.076, -0.014),
    tick(side === 1 ? 0.108 : 1.524, 0.79, -0.014),
    '#22242a',
  )
  disc(g, f, x, y, -0.015, r * 0.145, graphite)
}

function shutter(g: Batch, f: Frame, x: number, y: number, r: number, side: number) {
  disc(g, f, x, y, -0.004, r * 1.12, rim, 28)
  disc(g, f, x, y, -0.006, r * 1.05, graphite, 28)
  disc(g, f, x, y, -0.009, r * 0.858, '#131723', 24)
  for (let j = -2; j <= 2; j++) {
    const v = j * r * 0.282,
      l = Math.sqrt((r * 0.81) ** 2 - v * v)
    g.rod(
      point(f, x - l, y + v + side * l * 0.25, -0.012),
      point(f, x + l, y + v - side * l * 0.25, -0.012),
      r * 0.067,
      basalt,
      5,
    )
  }
}

function key(g: Batch, f: Frame, x: number, y: number, size: number, c: string, i: number) {
  const q = size
  g.box(f, x, y - q * 0.5, -0.009, q, q, 0.019, '#282936', 1, true)
  g.box(f, x, y - q * 0.394, -0.021, q * 0.79, q * 0.79, 0.008, c, 1.3, true)
  const icon = c === '#d93930' ? '#f5eadf' : basalt
  if (i % 3 === 0) {
    for (const s of sides)
      g.box(f, x + s * q * 0.139, y - q * 0.202, -0.027, q * 0.066, 0.39 * q, 0.002, icon, 1, true)
  } else if (i % 3 === 1) {
    disc(g, f, x, y, -0.027, q * 0.174, icon, 8)
    disc(g, f, x, y, -0.028, q * 0.099, c, 8)
  } else g.box(f, x, y - q * 0.044, -0.027, q * 0.356, q * 0.09, 0.002, icon, 1, true)
  g.box(f, x, y + q * 0.219, -0.026, q * 0.65, 0.002, 0.001, '#ffffff', 1.14, true)
}

function fittings(g: Batch, layout: CabLayout, s: number) {
  const { distance: d, screenW, top, bottom } = layout
  const f = place(0, -d)
  const start = screenW / 2 + 0.033
  const span = shoulder - start
  const u = (t: number) => s * (start + span * t)
  const v = (t: number) => top - (top - bottom) * t
  const r = Math.min(span * 0.109, (top - bottom) * 0.134)
  pressureGauge(g, f, u(0.147), v(0.259), r, s)
  trim(
    g,
    f,
    u(0.445),
    v(0.253),
    span * 0.315,
    r * 2.1,
    0.008,
    [
      [0, -0.002, basalt],
      [0.005, -0.01, graphite],
      [0.009, -0.007, glass],
    ],
    '#18202a',
  )
  if (s < 0) g.box(f, u(0.517), v(0.222), -0.015, 0.014, 0.014, 0.007, '#efd462', 1.3, true)
  shutter(g, f, u(0.811), v(0.337), Math.min(span * 0.147, (top - bottom) * 0.18), s)
  const size = Math.min(0.044, span * 0.091, (top - bottom) * 0.145)
  for (let i = 0; i < 3; i++)
    key(
      g,
      f,
      u(0.142 + i * 0.181),
      v(0.49),
      size,
      i === 0 ? '#ccd8df' : s === 1 && i === 2 ? '#ffcd55' : '#d93930',
      i,
    )
  const gripY = v(0.619)
  const p = (n: number, b: number) => point(f, u(n), gripY, -b)
  tube(
    g,
    [
      p(0.044, 0),
      p(0.044, 0.018),
      p(0.063, 0.033),
      p(0.105, 0.039),
      p(0.565, 0.039),
      p(0.607, 0.033),
      p(0.626, 0.018),
      p(0.626, 0),
    ],
    0.014,
    graphite,
    8,
  )
  for (const n of [0.044, 0.626]) disc(g, f, u(n), gripY, -0.004, 0.022, basalt, 10)
  const colours = ['#69b69b', '#48a589', '#d7dde0', '#96b5bb', '#f6f1d5', '#ffcf5a']
  for (let i = 0; i < 6; i++)
    key(g, f, u(0.069 + i * 0.098), v(0.818), size * 0.947, colours[s > 0 ? i : 5 - i], i)
  for (const n of [0.048, 0.95])
    for (const q of [0.121, 0.911]) disc(g, f, u(n), v(q), -0.004, 0.006, rim, 8)

  const side = place(s * shoulder, -d, s * angle)
  const a = (x: number) => s * wing * x
  trim(
    g,
    side,
    a(0.454),
    v(0.398),
    wing * 0.506,
    (top - bottom) * 0.482,
    0.012,
    [
      [0, -0.001, basalt],
      [0.007, -0.012, graphite],
      [0.017, -0.015, glass],
    ],
    s < 0 ? '#496477' : '#192332',
  )
  if (s < 0) {
    for (let i = 0; i < 4; i++)
      g.box(
        side,
        a(0.439),
        v(0.293 + i * 0.075),
        -0.019,
        0.206 - i * 0.029,
        0.006,
        0.003,
        i === 0 ? '#e4f2dc' : '#89acc1',
        1.15,
        true,
      )
  }
  for (let j = 0; j < 6; j++)
    key(
      g,
      side,
      a(0.263 + j * 0.072),
      v(0.786),
      size,
      ['#eee8df', '#aad0d3', '#69c5aa', '#e1e4eb', '#e9d8bd', '#eb6451'][j],
      j,
    )
  const k = a(0.134),
    t = v(0.735)
  disc(g, side, k, t, -0.012, 0.037, basalt, 18)
  disc(g, side, k, t, -0.019, 0.032, s < 0 ? '#e34739' : '#eec447', 18)
  trim(
    g,
    side,
    a(0.841),
    v(0.513),
    0.111,
    (top - bottom) * 0.703,
    0.008,
    [
      [0, -0.002, rim],
      [0.007, -0.013, graphite],
    ],
    '#2f3947',
  )
  for (const n of [0.377, 0.653]) {
    disc(g, side, a(0.841), v(n), -0.021, 0.025, alloy)
    disc(g, side, a(0.841), v(n), -0.023, 0.02, graphite)
    g.box(side, a(0.841), v(n), -0.025, 0.004, 0.018, 0.004, enamel, 1, true)
  }
  if (s > 0) {
    g.rod(point(side, 0.443, v(0.827), -0.028), point(side, 0.412, v(0.512), -0.176), 0.013, alloy)
    g.rod(
      point(side, 0.365, v(0.512), -0.176),
      point(side, 0.467, v(0.512), -0.176),
      0.027,
      graphite,
      10,
    )
  }
}

function shell(g: Batch, l: CabLayout) {
  const { distance: d, top, bottom } = l
  const depth = d + 0.296,
    end = d - retreat
  const corner = 0.849
  const sill = Math.min(top - 0.033, -0.316)
  const header = 0.591
  const p = (s: number, x: number, y: number, distance: number) => point(front, s * x, y, distance)
  const plane = (
    w: number,
    y: number,
    z: number,
    ww: number,
    yy: number,
    zz: number,
    c: string,
    a = 1,
    b = a,
  ) => g.quad(p(-1, w, y, z), p(1, w, y, z), p(1, ww, yy, zz), p(-1, ww, yy, zz), c, a, b)
  plane(sideWall, floor, -partition, sideWall, floor, end, '#606774', 0.74, 0.44)
  plane(sideWall, roof, -partition, sideWall, roof, end, '#d7d4ca', 0.71, 1.08)
  plane(shoulder, roof, end, corner, roof, depth, '#d7d4ca', 1.08, 0.88)
  plane(corner, header, depth, corner, roof, depth, basalt, 0.57, 0.99)
  plane(corner, header - 0.028, depth, corner, header, depth - 0.024, graphite)
  plane(shoulder, top, d, corner, top, depth, '#818b96', 1.19, 0.79)
  plane(shoulder, bottom, d, shoulder, top, d, enamel, 0.78, 1.18)
  plane(shoulder, floor, d, shoulder, bottom, d, '#727b87', 0.47, 0.84)
  plane(shoulder, floor, end, shoulder, floor, d, '#535867')
  for (const s of sides) {
    // All parts share a polyline. Looking across the side console no
    // longer exposes the floor or an outside wall through its joint.
    const tip = (y: number) => p(s, corner, y, depth)
    const hinge = (y: number) => p(s, shoulder, y, d)
    const edge = (y: number) => p(s, sideWall, y, end)
    const back = (y: number) => p(s, sideWall, y, -partition)
    g.quad(hinge(bottom), edge(bottom), edge(top), hinge(top), enamel, 0.68, 1.08)
    g.quad(hinge(floor), edge(floor), edge(bottom), hinge(bottom), '#727b87', 0.46, 0.75)
    g.triangle(p(s, shoulder, floor, end), edge(floor), hinge(floor), '#565d64')
    g.triangle(hinge(top), edge(top), tip(top), '#87949d', 1.08, 0.82)
    g.triangle(p(s, shoulder, roof, end), edge(roof), tip(roof), '#d7d4ca', 1.08, 0.88)
    g.quad(edge(header), tip(header), tip(roof), edge(roof), '#444d59', 0.53, 0.91)
    g.quad(back(floor), edge(floor), edge(sill), back(sill), '#878e94', 0.48, 0.93)
    g.quad(back(header), edge(header), edge(roof), back(roof), '#b2b4b1', 0.79, 1.01)
    g.rod(tip(top - 0.019), tip(header + 0.097), 0.049, graphite, 10)
    g.rod(
      p(s, corner + 0.027, top, depth - 0.036),
      p(s, corner + 0.027, header + 0.062, depth - 0.036),
      0.033,
      alloy,
      8,
    )
    g.rod(edge(sill - 0.013), edge(header + 0.087), 0.06, basalt, 10)
    g.rod(edge(top), tip(top), 0.031, graphite, 9)
    g.rod(edge(header), tip(header), 0.033, graphite, 9)
    const middle = (partition - end) / 2
    const f = place(s * sideWall, middle, s * 90)
    const w = partition + end
    trim(g, f, 0, (sill + header) / 2, w + 0.029, header - sill + 0.096, 0.086, [
      [0, -0.013, basalt],
      [0.027, -0.039, rim],
      [0.046, -0.034, graphite],
      [0.067, -0.007, graphite],
      [0.079, 0.024, '#111a22'],
    ])
    g.box(f, 0, sill - 0.067, -0.034, w, 0.065, 0.114, basalt)
    g.box(f, 0, sill - 0.039, -0.079, w, 0.019, 0.041, alloy)
    g.box(f, 0, header - 0.005, -0.014, w, 0.052, 0.09, graphite)
    g.box(f, s * w * 0.287, sill + 0.018, -0.018, 0.032, header - sill - 0.045, 0.059, '#363d46')
    g.box(f, s * w * 0.287, -0.166, -0.063, 0.051, 0.131, 0.044, basalt)
    g.box(f, s * w * 0.287, -0.151, -0.087, 0.015, 0.096, 0.017, alloy)
    trim(
      g,
      f,
      -0.02,
      (floor + sill) * 0.5,
      w - 0.172,
      sill - floor - 0.22,
      0.056,
      [
        [0, -0.004, graphite],
        [0.008, -0.013, basalt],
        [0.024, -0.016, rim],
      ],
      '#9aa1a4',
    )
    g.box(f, -0.03, sill - 0.198, -0.044, 0.394, 0.033, 0.064, graphite)
    g.box(f, -0.03, sill - 0.176, -0.081, 0.409, 0.016, 0.026, alloy)
    for (let i = 0; i < 5; i++)
      g.box(f, -0.17, floor + 0.178 + i * 0.026, -0.024, 0.36, 0.011, 0.013, '#414854', 1, true)
    const wingPlane = place(s * shoulder, -d, s * angle)
    for (const [by, shade] of [
      [top, rim],
      [bottom, '#ccc9c2'],
    ] as const) {
      g.box(wingPlane, s * wing * 0.5, by - 0.009, 0, wing + 0.014, 0.021, 0.037, shade)
      g.box(front, s * shoulder * 0.5, by - 0.009, d, shoulder, 0.021, 0.037, shade)
    }
    const ctr = bottom - 0.58
    trim(
      g,
      wingPlane,
      s * wing * 0.505,
      ctr + 0.272,
      wing - 0.058,
      0.54,
      0.017,
      [
        [0, -0.005, graphite],
        [0.006, -0.013, basalt],
        [0.013, -0.012, rim],
      ],
      '#8997a4',
    )
    g.box(wingPlane, s * wing * 0.505, bottom - 0.099, -0.033, 0.136, 0.021, 0.035, graphite)
    for (const y of [bottom - 0.16, bottom - 0.219, bottom - 0.278])
      disc(g, front, s * 0.494, y, d - 0.009, 0.021, s === 1 ? basalt : '#974f44')
    const pedal = s * 0.129
    g.box(front, pedal, floor + 0.052, d - 0.261, 0.161, 0.061, 0.284, graphite)
    for (let i = 0; i < 6; i++)
      g.box(front, pedal, floor + 0.113, d - 0.161 - i * 0.04, 0.146, 0.008, 0.01, rim, 1, true)
  }
  g.box(front, 0, 0.605, d + 0.191, 1.666, 0.137, 0.188, '#2a3342')
  g.box(front, 0, 0.612, d + 0.086, 1.631, 0.107, 0.041, '#535e6c')
  g.box(front, 0, 0.599, d + 0.072, 1.58, 0.025, 0.048, graphite)
  for (const s of sides) {
    g.box(front, s * 0.727, 0.244, d + 0.116, 0.006, 0.374, 0.007, graphite)
    g.box(front, s * 0.727, 0.23, d + 0.116, 0.018, 0.039, 0.022, basalt)
  }
}

function windscreen(g: Batch, l: CabLayout) {
  const { distance: d, top, h, w, mirrorY: y, mirrorW: mw, mirrorH: mh } = l
  g.box(front, 0, y + 0.024, d + 0.038, 0.026, 0.635 - y, 0.054, graphite)
  trim(
    g,
    front,
    0,
    y,
    mw + 0.043,
    mh + 0.039,
    0.026,
    [
      [0, d + 0.044, basalt],
      [0.004, d + 0.021, graphite],
      [0.012, d + 0.009, '#303843'],
      [0.018, d + 0.004, glass],
    ],
    glass,
  )
  const x = Math.min(0.663, w * 1.15)
  const at = (a: number, b: number, z = 0): Vec => point(front, -x * a, b, d + 0.184 + z)
  // Paired linkage parked to the left of the driver's sight line.
  const pivot = h * 0.062,
    end = Math.min(0.418, h * 0.559)
  for (const a of [0.51, 0.63]) {
    g.box(front, -x * a, top - 0.036, d + 0.16, 0.052, 0.059, 0.095, graphite)
    disc(g, front, -x * a, top + 0.018, d + 0.105, 0.015, rim, 10)
  }
  g.rod(at(0.51, top + 0.01), at(0.904, pivot), 0.008, graphite)
  g.rod(at(0.63, top + 0.01), at(0.981, pivot - 0.014), 0.005, basalt)
  g.rod(at(0.873, pivot + 0.006), at(1.034, pivot - 0.036), 0.012, graphite)
  const blade = (y: number) => 0.867 + (0.245 * (y - top - 0.035)) / (end - top - 0.035)
  g.rod(at(1.017, pivot - 0.029), at(blade(pivot - 0.029), pivot - 0.029, 0.017), 0.011, basalt)
  g.rod(at(0.867, top + 0.035, 0.015), at(1.112, end, 0.015), 0.012, graphite, 8)
  g.rod(at(0.902, top + 0.039, 0.025), at(1.14, end, 0.025), 0.006, basalt)
  for (const y of [top + 0.059, end - 0.03])
    g.rod(at(blade(y), y, 0.015), at(blade(y) + 0.034, y, 0.023), 0.007, graphite)
  const foot = place(-0.706, -d - 0.159)
  g.box(foot, 0, top, 0, 0.056, 0.075, 0.05, basalt)
  tube(
    g,
    [
      point(foot, 0, top + 0.044),
      point(foot, 0, top + 0.137),
      point(foot, -0.027, top + 0.169),
      point(foot, -0.084, top + 0.195),
      point(foot, -0.138, top + 0.204),
    ],
    0.011,
    graphite,
  )
}

export function driverDesk(g: Batch, l: CabLayout, vehicle?: Stock) {
  shell(g, l)
  windscreen(g, l)
  const { distance: d, top, screenW, screenH, centerY } = l
  trim(
    g,
    front,
    0,
    centerY,
    screenW + 0.059,
    screenH + 0.059,
    0.016,
    [
      [0, d - 0.002, graphite],
      [0.005, d - 0.019, basalt],
      [0.012, d - 0.028, graphite],
      [0.024, d - 0.029, glass],
    ],
    glass,
  )
  for (const s of sides) {
    for (const n of sides)
      disc(
        g,
        front,
        s * (screenW / 2 + 0.017),
        centerY + n * (screenH / 2 + 0.015),
        d - 0.033,
        0.0037,
        alloy,
        7,
      )
    if (!vehicle) fittings(g, l, s)
  }
  if (vehicle) fleetDesk(g, l, vehicle)
  const lamp = Math.min(l.w * 0.778, 0.43)
  trim(
    g,
    front,
    lamp,
    top + 0.019,
    0.157,
    0.041,
    0.009,
    [
      [0, d + 0.126, basalt],
      [0.006, d + 0.082, graphite],
      [0.009, d + 0.081, basalt],
    ],
    graphite,
  )
  for (let i = 0; i < 4; i++)
    g.box(
      front,
      lamp + (i - 1.5) * 0.032,
      top + 0.01,
      d + 0.077,
      0.018,
      0.018,
      0.012,
      i === 0 ? '#ffe770' : '#cb842f',
      1.28,
      true,
    )
}
