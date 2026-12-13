import { clamp } from '../../shared/geo'
import { Batch } from '../city/batch'
import { offset, place, point, type Frame } from '../city/space'

const black = '#1e2732',
  iron = '#495262',
  rim = '#76838a',
  shell = '#e3ded2',
  ivory = '#f9f4e3'
const sides = [-1, 1]
const base = place(0, 0)

// The desk is set back on narrow screens. Size the instrument in metres at
// that depth so it stays legible, with a clear view of the rails above it.
export function cabLayout(width: number, height: number, fov: number) {
  const half = Math.tan((fov * Math.PI) / 360)
  const distance = clamp(1.02 / ((width / height) * half), 0.8, 1.52)
  const h = half * distance,
    w = (h * width) / height
  const unit = (2 * h) / height
  const screenW = Math.min(width * 0.62, clamp(width * 0.31, 238, 368)) * unit
  const screenH =
    Math.min(height * 0.17, clamp(height * 0.132, 54, 106), (screenW / unit) * 0.445) * unit
  const centerY = -h * (height < 425 ? 0.611 : 0.68)
  const top = centerY + screenH * 0.5 + Math.min(0.066, 0.081 * h)
  const bottom = Math.min(centerY - screenH * 0.5 - 0.062, top - 0.29)
  const roof = clamp(h * 1.12, 0.73, 1.48)
  const mirrorW = Math.min(w * 0.455, 0.41)
  const mirrorH = mirrorW / 3.3
  const mirrorY = Math.min(roof - mirrorH, h * (width < 724 ? 0.594 : 0.746))
  return { distance, w, h, top, bottom, roof, centerY, screenW, screenH, mirrorW, mirrorH, mirrorY }
}
export type CabLayout = ReturnType<typeof cabLayout>

function circle(g: Batch, f: Frame, x: number, y: number, d: number, r: number, color: string, n = 16) {
  const p = (a: number) =>
    point(f, x + Math.sin((a * 2 * Math.PI) / n) * r, y + Math.cos((a * 2 * Math.PI) / n) * r, d)
  const c = point(f, x, y, d)
  for (let i = 0; i < n; i++) g.triangle(p(i), p(i + 1), c, color, 0.79, 1.15)
}

function mounting(g: Batch, f: Frame, x: number, y: number, d: number) {
  circle(g, f, x, y, d, 0.006, iron, 8)
  circle(g, f, x, y, d - 0.001, 0.0035, '#c8d0d3', 6)
}

function dial(g: Batch, x: number, y: number, d: number, r: number, side: number) {
  g.box(base, x, y - r * 1.18, d, r * 2.35, r * 2.36, 0.018, black)
  g.box(base, x, y - r * 1.05, d - 0.01, r * 2.1, r * 2.1, 0.005, '#e6e5db')
  const tick = (a: number, l: number, depth = 0.014) =>
    point(base, x + Math.sin(a) * l * r, y + Math.cos(a) * l * r, d - depth)
  for (let i = -9; i <= 9; i++) {
    const a = i * 0.225
    g.quad(
      tick(a - 0.025, 0.93),
      tick(a + 0.025, 0.93),
      tick(a + 0.023, i % 3 ? 0.83 : 0.67),
      tick(a - 0.023, i % 3 ? 0.83 : 0.67),
      i > 6 ? '#bc3b2b' : black,
    )
  }
  g.triangle(tick(-1, 0.11, 0.015), tick(1.68, 0.09, 0.015), tick(side * 0.46, 0.87, 0.015), '#363a3d')
  circle(g, base, x, y, d - 0.016, r * 0.115, black, 10)
}
const caps = ['#d9e3df', '#8fafbd', '#fff6cf', '#438a66', '#fcda54', '#de513f']
function keycap(g: Batch, f: Frame, x: number, y: number, d: number, s: number, code: number) {
  g.box(f, x, y - s * 0.5, d, s * 0.99, s, s * 0.48, black)
  g.box(f, x, y - s * 0.4, d - s * 0.23, s * 0.8, s * 0.8, s * 0.16, caps[code], 1.28)
  g.box(f, x, y + s * 0.27, d - s * 0.32, s * 0.64, 0.003, 0.0015, ivory)
  const z = d - s * 0.34
  if (code % 2) g.box(f, x, y - s * 0.04, z, s * 0.39, s * 0.08, 0.002, iron)
  else {
    circle(g, f, x, y, z, s * 0.2, iron, 9)
    circle(g, f, x, y, z - 0.001, s * 0.128, caps[code], 9)
  }
}

function panel(g: Batch, layout: CabLayout, side: number) {
  const { distance: d, screenW, top, bottom } = layout
  const left = screenW * 0.5 + 0.039
  const area = Math.max(0.31, 0.761 - left)
  const u = (v: number) => side * (left + v * area)
  const v = (t: number) => top - (top - bottom) * t
  const r = Math.min(area * 0.124, (top - bottom) * 0.134)
  const metal = offset(base, 0, 0, d)
  const y = v(0.23)
  dial(g, u(0.155), y, d - 0.026, r, side)
  const p = u(0.488)
  g.box(metal, p, y - r * 1.16, -0.024, area * 0.348, r * 2.33, 0.034, black)
  g.box(metal, p, y - r * 0.56, -0.042, area * 0.251, r * 1.18, 0.006, '#303642')
  for (let k = 0; k < 4; k++) {
    const x = p + side * (k - 1.5) * area * 0.055
    g.box(metal, x, y - 0.016, -0.048, 0.009, 0.009 + k * 0.005, 0.003, k === 0 ? '#8fbd83' : rim)
  }
  const span = Math.min(0.049, (top - bottom) * 0.147, area * 0.099)
  for (let i = 0; i < 3; i++)
    keycap(
      g,
      base,
      u(0.12 + i * 0.215),
      v(0.474),
      d - 0.049,
      span,
      i === 0 ? 0 : side > 0 && i === 2 ? 4 : 5,
    )
  for (let i = 0; i < 6; i++)
    keycap(
      g,
      base,
      u(0.06 + i * 0.098),
      v(0.818),
      d - 0.036,
      span * 0.94,
      [3, 3, 0, 1, 0, 4][side > 0 ? i : 5 - i],
    )
  // A pair of horizontal grips, with the mounts behind the tube.
  for (const a of [0.078, 0.599])
    g.rod(point(metal, u(a), v(0.623), -0.021), point(metal, u(a), v(0.623), -0.095), 0.021, iron, 8)
  g.rod(
    point(metal, u(0.035), v(0.623), -0.093),
    point(metal, u(0.64), v(0.623), -0.093),
    0.022,
    '#3b434e',
    12,
  )
  for (const k of [0.035, 0.64]) circle(g, metal, u(k), v(0.623), -0.094, 0.02, iron, 8)
  const vent = u(0.835),
    vy = v(0.35),
    vr = Math.min(area * 0.143, (top - bottom) * 0.191)
  circle(g, metal, vent, vy, -0.036, vr * 1.12, rim, 28)
  circle(g, metal, vent, vy, -0.039, vr * 1.02, black, 28)
  circle(g, metal, vent, vy, -0.042, vr * 0.78, '#080e19', 24)
  for (let i = -2; i <= 2; i++) {
    const y = i * vr * 0.269
    const radius = Math.sqrt((vr * 0.78) ** 2 - y * y)
    g.rod(
      point(metal, vent - radius, vy + y - 0.19 * radius, -0.046),
      point(metal, vent + radius, vy + y + 0.19 * radius, -0.046),
      0.0042,
      iron,
      5,
    )
  }
  for (const n of [0.075, 0.919]) mounting(g, metal, u(0.938), v(n), -0.032)
  const turn = place(side * (left + area), -d, side * 33)
  g.box(turn, side * 0.33, bottom, -0.006, 0.67, top - bottom, 0.05, shell, 1.15)
  g.box(turn, side * 0.33, top - 0.005, 0, 0.68, 0.03, 0.095, rim)
  g.box(turn, side * 0.27, v(0.63), -0.035, 0.372, (top - bottom) * 0.47, 0.015, black)
  g.box(
    turn,
    side * 0.27,
    v(0.568),
    -0.044,
    0.312,
    (top - bottom) * 0.356,
    0.009,
    side < 0 ? '#6e94a0' : '#313842',
  )
  if (side < 0)
    for (let k = 0; k < 4; k++)
      g.box(
        turn,
        -0.25,
        v(0.265 + 0.065 * k),
        -0.054,
        0.175 + k * 0.029,
        0.008,
        0.003,
        k === 0 ? '#edf9d5' : '#3a586b',
      )
  for (let j = 0; j < 5; j++)
    keycap(g, turn, side * (0.142 + span * j), v(0.794), -0.058, span, [0, 3, 1, 0, 2][j])
  circle(g, turn, side * 0.056, v(0.709), -0.079, 0.041, black)
  circle(g, turn, side * 0.056, v(0.709), -0.087, 0.036, side < 0 ? '#da4531' : '#edc345')
  g.box(turn, side * 0.35, bottom - 0.59, 0.06, 0.73, 0.6, 0.24, iron)
  if (side > 0) {
    g.rod(point(turn, 0.53, v(0.77), -0.08), point(turn, 0.49, v(0.31), -0.21), 0.014, rim)
    g.rod(point(turn, 0.44, v(0.31), -0.21), point(turn, 0.54, v(0.31), -0.21), 0.032, black, 10)
  }
}

function glazing(g: Batch, layout: CabLayout) {
  const { distance: d, top, roof, w, h, mirrorW, mirrorH, mirrorY } = layout
  const front = d + 0.209
  const width = clamp(w * 1.1, 0.82, 1.18)
  for (const side of sides) {
    const lower = point(base, side * width, top - 0.13, front)
    const upper = point(base, side * width * 0.935, roof, front - 0.067)
    g.rod(lower, upper, 0.043, black, 9)
    g.rod(
      point(base, side * (width + 0.04), top - 0.13, front),
      point(base, side * (width * 0.935 + 0.04), roof, front - 0.067),
      0.038,
      rim,
      9,
    )
    g.rod(upper, point(base, side * 1.24, roof, d - 0.53), 0.062, iron)
    g.box(base, side * 1.225, -1.46, d - 0.695, 0.07, 1.06, 2.1, '#697580')
    g.box(base, side * 1.223, -0.445, d - 0.695, 0.09, 0.074, 2.1, black)
    for (const z of [-0.65, 0.78 * d]) {
      g.box(base, side * 1.222, -0.42, z, 0.07, roof + 0.44, 0.108, black)
      g.box(base, side * 1.202, -0.42, z, 0.07, roof + 0.44, 0.069, rim)
    }
    const a = point(base, side * width * 0.88, roof, front - 0.04)
    const b = point(base, side * width * 0.86, roof * 0.355, front - 0.04)
    g.rod(a, b, 0.005, black)
    g.box(base, side * width * 0.86, roof * 0.355, front - 0.04, 0.022, 0.051, 0.023, iron)
  }
  g.box(base, 0, roof - 0.066, d * 0.5 - 0.25, 2.54, 0.102, d + 1.05, '#b3b0a7', 1.33)
  g.box(base, 0, roof - 0.112, front - 0.03, 2.37, 0.13, 0.076, black)
  g.box(base, 0, roof - 0.095, front - 0.078, 1.91, 0.132, 0.048, '#526273')
  g.box(base, 0, mirrorY, d + 0.021, 0.027, roof - mirrorY + 0.012, 0.044, black)
  g.box(
    base,
    0,
    mirrorY - mirrorH * 0.5 - 0.012,
    d + 0.018,
    mirrorW + 0.026,
    mirrorH + 0.024,
    0.035,
    black,
  )
  g.box(base, 0, mirrorY - mirrorH * 0.5 - 0.012, d + 0.018, mirrorW + 0.015, 0.006, 0.04, iron)
  // Off-centre pantograph wiper and twin linkage at the left of the glass.
  const x = Math.min(width * 0.77, w * 0.931)
  const at = (k: number, t: number, delta = 0) => point(base, -x * k, t, front - 0.072 + delta)
  g.rod(at(0.53, top - 0.04), at(0.91, h * 0.05), 0.014, black)
  g.rod(at(0.64, top - 0.04), at(0.98, h * 0.014), 0.009, black)
  g.rod(at(0.92, h * 0.052), at(1, h * 0.035), 0.02, iron)
  g.rod(at(0.88, top + 0.001), at(1.073, h * 0.54), 0.013, black, 8)
  g.rod(at(0.91, top + 0.01, 0.015), at(1.1, h * 0.54, 0.015), 0.006, iron)
  g.rod(at(0.63, top - 0.04), at(0.8, top + 0.116), 0.022, black)
}

export function driverDesk(g: Batch, layout: CabLayout) {
  const { distance: d, top, bottom, screenW, screenH, centerY } = layout
  glazing(g, layout)
  g.box(base, 0, -1.55, d + 0.17, 2.34, 1.55 + top, 0.21, iron)
  g.box(base, 0, bottom, d + 0.06, 1.6, top - bottom, 0.16, shell, 1.19)
  g.box(base, 0, top - 0.011, d + 0.063, 1.615, 0.035, 0.23, '#83939d', 1.21)
  g.box(base, 0, top - 0.023, d - 0.046, 1.58, 0.018, 0.02, '#4e5964')
  g.box(base, 0, -1.52, d + 0.06, 1.61, 1.53 + bottom, 0.15, '#737d89')
  for (const s of sides) {
    g.box(base, 0.52 * s, bottom - 0.72, d - 0.022, 0.45, 0.68, 0.018, '#8e949d')
    g.box(base, 0.52 * s, bottom - 0.14, d - 0.046, 0.136, 0.021, 0.029, black)
    for (let i = 0; i < 6; i++)
      g.box(base, 0.52 * s, bottom - 0.454 - i * 0.029, d - 0.033, 0.234, 0.011, 0.014, iron)
    g.box(base, 0.127 * s, -1.411, d - 0.31, 0.158, 0.09, 0.26, black)
    for (let i = 0; i < 5; i++)
      g.box(base, 0.127 * s, -1.315, d - 0.24 - i * 0.04, 0.118, 0.008, 0.01, rim)
  }
  g.box(base, 0, bottom - 0.021, d - 0.019, 1.6, 0.024, 0.059, ivory, 0.93)
  g.box(
    base,
    0,
    centerY - screenH * 0.5 - 0.029,
    d - 0.037,
    screenW + 0.062,
    screenH + 0.058,
    0.064,
    iron,
  )
  g.box(
    base,
    0,
    centerY - screenH * 0.5 - 0.022,
    d - 0.065,
    screenW + 0.051,
    screenH + 0.045,
    0.026,
    '#12171e',
  )
  for (const s of sides) {
    for (const n of sides)
      mounting(g, base, s * (screenW * 0.5 + 0.015), centerY + n * (screenH * 0.5 + 0.012), d - 0.079)
    panel(g, layout, s)
  }
  const lamps = Math.min(layout.w * 0.6, 0.508)
  g.box(base, lamps, top + 0.018, d + 0.08, 0.176, 0.052, 0.058, black)
  for (let i = 0; i < 4; i++)
    g.box(
      base,
      lamps + (i - 1.5) * 0.041,
      top + 0.026,
      d + 0.047,
      0.024,
      0.024,
      0.008,
      i === 0 ? '#ffd353' : '#967253',
      1.22,
    )
}

const red = '#ee4932',
  steel = '#b6b9b9',
  upholstery = '#575469'
function seat(g: Batch, f: Frame, side: number) {
  const x = side * 0.778
  g.box(f, x, -1.34, 0.09, 0.63, 0.36, 0.33, '#78787f')
  g.box(f, x, -1.027, 0, 0.81, 0.11, 0.44, '#b3b0ae')
  for (const n of sides) {
    const c = x + n * 0.204
    g.box(f, c, -0.93, 0, 0.391, 0.089, 0.42, upholstery)
    g.box(f, c, -0.967, 0.236, 0.396, 0.61, 0.087, '#888890')
    g.box(f, c, -0.87, 0.184, 0.377, 0.49, 0.076, upholstery)
    g.box(f, c, -0.362, 0.22, 0.35, 0.052, 0.098, upholstery)
    const pad = (dx: number, y: number, d: number) => point(f, c + dx, y, d)
    g.quad(
      pad(-0.185, -0.884, 0.147),
      pad(0.185, -0.884, 0.147),
      pad(0.173, -0.342, 0.153),
      pad(-0.173, -0.342, 0.153),
      '#fffdfd',
      0.65,
      1.34,
      'seating',
    )
    g.quad(
      pad(-0.182, -0.838, -0.192),
      pad(0.182, -0.838, -0.192),
      pad(0.182, -0.838, 0.147),
      pad(-0.182, -0.838, 0.147),
      '#f4efff',
      1.14,
      0.55,
      'seating',
    )
    g.quad(
      pad(-0.178, -0.865, 0.282),
      pad(0.178, -0.865, 0.282),
      pad(0.169, -0.374, 0.282),
      pad(-0.169, -0.374, 0.282),
      '#cdcadd',
      0.64,
      1.28,
      'seating',
    )
    g.box(f, c, -0.414, 0.284, 0.328, 0.016, 0.018, steel)
    g.rod(point(f, c - 0.148, -0.322, 0.237), point(f, c + 0.148, -0.322, 0.237), 0.025, black)
  }
  g.rod(point(f, x - side * 0.425, -0.97, 0.227), point(f, x - side * 0.425, -0.48, 0.227), 0.019, steel)
  g.rod(point(f, x - side * 0.425, -0.48, 0.227), point(f, x - side * 0.32, -0.354, 0.227), 0.019, steel)
}
function stanchion(g: Batch, f: Frame, x: number, z: number) {
  const at = offset(f, x, 0, z)
  g.lathe(
    at,
    [
      [-1.42, 0.041],
      [-1.35, 0.041],
      [-1.34, 0.019],
      [0.74, 0.019],
      [0.74, 0.034],
      [0.8, 0.034],
    ],
    red,
    8,
  )
  for (const y of [-1.4, 0.74, -0.314])
    g.lathe(
      at,
      [
        [y, 0.026],
        [y + 0.044, 0.026],
      ],
      rim,
      8,
    )
  g.box(at, 0, -0.487, 0, 0.071, 0.148, 0.065, '#343941')
  g.box(at, 0, -0.477, -0.035, 0.059, 0.127, 0.017, '#efbd36')
  circle(g, at, 0, -0.407, -0.046, 0.021, '#aa412b', 10)
}

// The passenger compartment is built in train coordinates. Light comes
// from the roof strips. Windows remain open to the same travelling world.
export function passengerCar(g: Batch) {
  const f = place(0, 0, 180)
  g.box(f, 0, -1.5, 6.1, 2.52, 0.092, 15.3, '#929398')
  // Narrow penumbra on the aisle, with the darker edge under the seats.
  for (const s of sides) {
    for (const [a, b] of [
      [2.425, 6.45],
      [7.89, 11.26],
    ]) {
      const p = (x: number, z: number) => point(f, x * s, -1.405, z)
      g.quad(p(0.25, a), p(0.25, b), p(1.245, b), p(1.245, a), '#93969b', 1, 0.26)
    }
    g.box(f, s * 0.332, 0.598, 3.575, 0.035, 0.194, 0.042, iron)
  }
  g.box(f, 0, 0.313, 3.585, 0.923, 0.31, 0.06, black)
  g.box(f, 0, 0.301, 3.585, 0.898, 0.015, 0.075, rim)
  g.box(f, 0, 0.8, 6.83, 2.56, 0.058, 12.41, '#f3eddf')
  for (const side of sides) {
    const u = (x: number) => side * x
    g.box(f, u(0.98), 0.576, 6.83, 0.56, 0.27, 12.41, '#dfdad1')
    g.box(f, u(0.717), 0.545, 6.83, 0.049, 0.195, 12.41, '#a39c90')
    g.box(f, u(0.556), 0.753, 6.83, 0.24, 0.051, 12.41, '#fff8dc', 1.72)
    g.box(f, u(0.448), 0.728, 6.83, 0.021, 0.098, 12.41, steel)
    g.box(f, u(0.542), -1.402, 6.81, 0.048, 0.006, 12.21, '#686d73')
    for (let i = 0; i < 24; i++)
      g.box(f, u(0.15 + i * 0.023), 0.793, 6.83, 0.009, 0.012, 12.41, '#a79c8f')
    // Glazed partition behind the driving seat and the end door posts.
    for (const z of [0.71, 12.85]) {
      g.box(f, u(0.962), -1.41, z, 0.66, 1.97, 0.106, '#ded8c8')
      g.box(f, u(0.928), -0.759, z - 0.068, 0.492, 1.09, 0.033, iron)
      g.box(f, u(0.925), -0.708, z - 0.09, 0.426, 0.97, 0.018, '#87a2ac')
      g.box(f, u(0.642), -1.43, z, 0.066, 2.23, 0.113, black)
      g.rod(point(f, u(0.595), -1.41, z - 0.07), point(f, u(0.595), 0.76, z - 0.07), 0.022, steel)
    }
    for (const z of [1.71, 7.17, 11.98]) {
      const door = offset(f, 0, 0, z)
      g.box(door, u(1.243), -1.4, 0, 0.09, 0.69, 1.53, '#d7cdb5')
      g.box(door, u(1.212), -0.747, 0, 0.103, 0.08, 1.5, black)
      g.box(door, u(1.21), 0.315, 0, 0.12, 0.271, 1.59, ivory)
      const notice = (d: number, h: number) => point(door, u(1.145), h, d)
      g.quad(
        notice(-0.515, 0.339),
        notice(0.515, 0.339),
        notice(0.515, 0.564),
        notice(-0.515, 0.564),
        '#fffefa',
        1.26,
        1,
        'route',
      )
      g.box(door, u(1.161), -0.58, 0, 0.071, 0.232, 0.138, '#dfba31')
      g.box(door, u(1.119), -0.526, 0, 0.012, 0.119, 0.105, '#458870')
      g.box(door, u(1.23), 0.282, 0, 0.09, 0.061, 1.5, black)
      for (const p of [-0.709, 0, 0.709]) {
        g.box(door, u(1.232), -1.41, p, 0.135, 1.83, 0.092, black)
        g.box(door, u(1.19), -1.41, p, 0.069, 1.86, 0.049, shell)
      }
      g.box(door, u(0.98), -1.403, 0, 0.468, 0.011, 1.401, '#f7ca38')
      g.box(door, u(0.762), -1.392, 0, 0.05, 0.01, 1.413, black)
      for (const n of sides) {
        stanchion(g, door, u(0.505), n * 0.73)
        g.rod(
          point(door, u(0.51), -0.633, n * 0.73),
          point(door, u(1.218), -0.633, n * 0.73),
          0.023,
          red,
        )
        g.rod(
          point(door, u(0.51), -0.983, n * 0.73),
          point(door, u(1.218), -0.983, n * 0.73),
          0.018,
          red,
        )
        g.rod(
          point(door, u(1.126), -0.93, n * 0.637),
          point(door, u(1.126), 0.185, n * 0.637),
          0.016,
          red,
        )
      }
    }
    for (const [a, b] of [
      [2.425, 6.45],
      [7.89, 11.26],
    ]) {
      const mid = (a + b) * 0.5
      g.box(f, u(1.24), -1.42, mid, 0.142, 0.831, b - a, '#ece8dc')
      g.box(f, u(1.214), -0.611, mid, 0.141, 0.064, b - a, iron)
      g.box(f, u(1.228), 0.44, mid, 0.13, 0.142, b - a, ivory)
      g.box(f, u(1.224), 0.393, mid, 0.128, 0.057, b - a, black)
      for (const z of [a, mid, b]) {
        g.box(f, u(1.24), -0.69, z, 0.139, 1.25, 0.214, black)
        g.box(f, u(1.216), -0.634, z, 0.104, 1.205, 0.151, shell)
      }
      for (let i = 0; i < 4; i++) {
        const d = a + (b - a) * (0.13 + 0.248 * i)
        seat(g, place(-side * 0.012, d, i < 2 ? 180 : 0), i < 2 ? side : -side)
      }
      stanchion(g, f, u(0.402), mid)
    }
    g.rod(point(f, u(0.443), 0.58, 1.214), point(f, u(0.443), 0.58, 12.34), 0.016, red)
  }
  for (const z of [0.72, 12.82]) {
    g.box(f, 0, 0.41, z, 1.26, 0.405, 0.144, shell)
    g.box(f, 0, 0.449, z - 0.079, 0.831, 0.215, 0.035, black)
    g.box(f, 0, -1.449, z, 1.25, 0.415, 0.126, '#87868a')
    g.box(f, 0, -1.063, z, 1.289, 0.044, 0.162, iron)
    for (const x of [-0.36, 0.0, 0.36]) g.box(f, x, 0.478, z - 0.106, 0.048, 0.014, 0.028, '#dfb061')
  }
  g.box(f, 0, -1.49, 12.99, 2.44, 2.32, 0.109, '#6d717a')
  for (const s of sides)
    for (let k = 0; k < 8; k++) g.box(f, s * (0.63 + k * 0.063), -1.42, 12.89, 0.03, 2.02, 0.105, iron)
  g.box(f, 0, -1.038, 12.894, 1.16, 1.45, 0.078, black)
  g.box(f, 0, -1.015, 12.846, 1.09, 1.36, 0.018, '#414858')
  for (const s of sides) g.box(f, s * 0.28, -0.639, 12.828, 0.45, 0.79, 0.023, '#637886')
  g.box(f, 0, -1.367, 12.896, 1.11, 1.905, 0.03, iron)
  g.box(f, 0, -0.709, 12.869, 0.981, 1.057, 0.032, '#7d939a')
}
