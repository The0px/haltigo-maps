import { languages, translator, type Language } from './i18n'

// Original single-line lettering. Each pen stroke starts at x,y, followed by
// cubic control-point pairs and endpoints. All three renderers use these curves.
const h = [
  [1, 54, -2, 38, 19, 18, 30, 21, 40, 24, 16, 63, 12, 89],
  [6, 68, 16, 56, 48, 57, 65, 52],
  [72, 17, 61, 36, 36, 95, 54, 89, 59, 88, 64, 83, 67, 80],
]
const loops = [
  108, 76, 129, 53, 149, 10, 135, 17, 121, 23, 95, 100, 119, 89, 143, 78, 180, 4, 159, 18, 147, 26, 125,
  99, 148, 88, 153, 86, 157, 81, 161, 75,
]
const lastO = [181, 57, 162, 51, 148, 90, 166, 90, 182, 90, 195, 53, 179, 57, 166, 60, 182, 89, 211, 61]
const letters: Record<Language, number[][]> = {
  fr: [
    [11, 91, 14, 77, 24, 48, 31, 34],
    [1, 49, 1, 29, 60, 7, 65, 30, 69, 46, 43, 56, 30, 56, 68, 52, 66, 79, 34, 89, 8, 97, 5, 83, 23, 76],
    [
      84, 57, 65, 50, 48, 89, 67, 90, 86, 90, 98, 51, 81, 56, 70, 60, 85, 81, 103, 58, 100, 68, 96, 79,
      93, 89, 98, 79, 118, 50, 125, 57, 131, 62, 107, 93, 124, 89, 132, 87, 143, 72, 151, 56, 148, 68,
      136, 127, 116, 124, 101, 122, 136, 101, 168, 75,
    ],
    [157, 40, 157, 39, 158, 38, 158, 38],
    [
      190, 57, 170, 49, 154, 90, 174, 90, 191, 90, 204, 53, 188, 56, 176, 60, 190, 82, 214, 56, 195, 98,
      216, 99, 235, 57, 220, 105, 248, 90, 261, 53, 256, 69, 276, 51, 273, 61, 261, 86, 266, 103, 303,
      67,
    ],
  ],
  nl: [
    ...h,
    [
      87, 57, 67, 51, 53, 90, 71, 90, 88, 90, 101, 53, 85, 57, 73, 60, 89, 82, 111, 56, 93, 98, 111, 99,
      146, 67,
    ],
    [117, 39, 117, 38, 118, 37, 118, 37],
  ],
  de: [
    ...h,
    [94, 64, 89, 40, 54, 73, 65, 88, 74, 100, 94, 67, 97, 56, 88, 81, 84, 104, ...loops],
    lastO,
  ],
  en: [...h, [67, 80, 106, 63, 84, 42, 69, 65, 53, 89, 80, 103, ...loops], lastO],
}

// Work out one timing per stroke from pen travel, once at module/asset load.
function distance(pts: number[]) {
  let total = 0,
    x = pts[0],
    y = pts[1]
  for (let i = 2; i < pts.length; i += 6) {
    for (let n = 1; n <= 12; n++) {
      const t = n / 12,
        u = 1 - t
      const at = (k: number) =>
        u * u * u * pts[k - 2] +
        3 * u * u * t * pts[k] +
        3 * u * t * t * pts[k + 2] +
        t * t * t * pts[k + 4]
      const a = at(i),
        b = at(i + 1)
      total += Math.hypot(a - x, b - y)
      x = a
      y = b
    }
  }
  return total
}

function lettering(code: Language) {
  const width = { fr: 303, nl: 146, de: 211, en: 211 }[code]
  const x = (340 - width) / 2
  const lines = letters[code]
  const lengths = lines.map(distance)
  const total = lengths.reduce((sum, n) => sum + n, 0)
  let written = 0
  const strokes = lines.map((stroke, i) => {
    const start = Math.round((written / total) * 1480)
    written += lengths[i]
    return {
      start,
      end: Math.max(start + 24, Math.round((written / total) * 1480)),
      points: stroke.map((v, k) => (k % 2 ? v : v + x)),
    }
  })
  // A little stretch of Haltigo's yellow line, ending at a station.
  const left = code === 'fr' ? 161 : 170 - width * 0.42,
    right = 170 + width * 0.43
  const terminal = Math.round(right)
  strokes.push({
    start: 1370,
    end: 1790,
    points: [Math.round(left), 112, Math.round(left + 36), 103, terminal - 28, 102, terminal, 107],
  })
  return { code, prompt: translator(code)('Choisis ta langue'), strokes }
}
export const greeting = {
  cycle: 3560,
  fade: 320,
  words: languages.map(lettering),
}
