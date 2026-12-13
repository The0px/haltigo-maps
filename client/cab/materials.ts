import { CanvasTexture, DoubleSide, MeshBasicMaterial, SRGBColorSpace } from 'three'
import { columns, tiles, type Tile } from '../city/batch'

// The surfaces are drawn just once. All track furniture, walls, ballast
// and paving still use a single draw call per 72 m section.
function drawAtlas() {
  const image = document.createElement('canvas')
  const s = 256
  image.width = image.height = s * 4
  const ctx = image.getContext('2d', { alpha: false })!
  const scale = image.width / (s * columns)
  ctx.scale(scale, scale)
  let seed = 217
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  function rect(x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color
    ctx.fillRect(x, y, w, h)
  }
  function disk(x: number, y: number, r: number, fill: string) {
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
  function tile(name: Tile, fill: string, draw: () => void) {
    ctx.save()
    const n = tiles[name]
    ctx.translate((n % columns) * s, Math.floor(n / columns) * s)
    ctx.beginPath()
    ctx.rect(0, 0, s, s)
    ctx.clip()
    rect(0, 0, s, s, fill)
    draw()
    ctx.restore()
  }
  const tone = (n: number) => {
    const v = Math.round(n)
    return 'rgb(' + v + ',' + v + ',' + v + ')'
  }
  function stone(w: number, h: number, brick = false) {
    for (let i = 0; i < s / h; i++)
      for (let j = brick ? -1 : 0; j < s / w; j++) {
        const x = (j + (brick && i % 2 ? 0.5 : 0)) * w,
          y = i * h
        rect(x + 0.7, y + 0.7, w - 1.4, h - 1.4, tone(203 + rand() * 49))
        rect(x + 1.5, y + 1, w - 2.5, 1.3, '#ffffff8a')
        rect(x + w - 2, y + 2, 1.2, h - 3, '#30292239')
        rect(x + 1, y + h - 2, w - 2, 1.1, '#482a1d47')
      }
  }
  rect(0, 0, s * columns, s * columns, 'white')
  tile('ballast', '#807971', () => {
    for (let i = 0; i < 3300; i++) {
      const x = rand() * s,
        y = rand() * s,
        r = 1.3 + rand() * 4.1
      ctx.fillStyle = tone(90 + rand() * 150)
      ctx.beginPath()
      for (let j = 0; j < 5; j++) {
        const a = (j * 2 * Math.PI) / 5 + rand() * 0.5
        ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.82)
      }
      ctx.fill()
      rect(x - r * 0.48, y - r * 0.64, r, 1, '#fff5cd70')
      rect(x - r * 0.4, y + r * 0.67, r * 1.1, 1, '#2d293785')
    }
  })
  tile('pavers', '#8e8576', () => stone(32, 32))
  tile('porcelain', '#988e88', () => stone(32, 16))
  tile('brick', '#cfc0b1', () => stone(10.667, 6.4, true))
  tile('cement', '#e5e3dd', () => {
    for (let i = 0; i < 256; i += 32) rect(i + rand() * 15, 0, rand() * 19, s, '#4439330b')
    for (const x of [14, 242])
      for (const y of [10, 128, 246]) {
        disk(x, y + 1, 2.4, '#fffff3')
        disk(x, y, 2.3, '#99918a')
      }
    rect(0, 0, 2, s, '#6c6862')
    rect(253, 0, 3, s, '#fffae9')
    rect(0, 0, s, 2, '#746e69')
  })
  tile('grille', '#f8faf8', () => {
    for (let i = -s; i < s * 2; i += 10) {
      ctx.beginPath()
      ctx.moveTo(i, 0)
      ctx.lineTo(i - s * 0.67, s)
      ctx.moveTo(i, 0)
      ctx.lineTo(i + s * 0.67, s)
      ctx.strokeStyle = '#3945549c'
      ctx.lineWidth = 2.2
      ctx.stroke()
    }
  })
  tile('glass', '#fff', () => {
    const glass = ctx.createLinearGradient(0, 0, 20, 256)
    glass.addColorStop(0, '#5287a4')
    glass.addColorStop(0.63, '#b1dae1')
    glass.addColorStop(0.65, '#527489')
    glass.addColorStop(1, '#2e455e')
    ctx.fillStyle = glass
    ctx.fillRect(0, 0, s, s)
    ctx.transform(1, 0, -0.55, 1, 0, 0)
    for (const [x, w] of [
      [61, 32],
      [174, 17],
      [205, 55],
      [353, 25],
    ])
      rect(x, 0, w, s, '#e6f4fa37')
  })
  tile('dark', '#2e353f', () => {
    for (let i = 0; i < s; i += 16) {
      rect(i, 0, 12, s, '#9b9fa7')
      rect(i, 0, 2, s, '#ede6d7')
      rect(i + 10, 0, 3, s, '#646565')
    }
  })
  tile('timber', '#976f4d', () => {
    for (let i = 0; i < s; i += 16) {
      rect(i, 0, 13, s, '#ebc18f')
      rect(i, 0, 2, s, '#fff4d8')
      rect(i + 13, 0, 3, s, '#49362c')
    }
  })
  tile('asphalt', '#d3cfcf', () => {
    for (let i = 0; i < 3200; i++)
      rect(rand() * s, rand() * s, rand() * 2, rand() * 2, tone(141 + rand() * 110))
  })
  // Original modular compositions echo the graphic walls of Waterloo
  // and the coloured strip panels of Janson.
  tile('mosaic', '#fbf1d8', () => {
    for (const [x, y, a, b] of [
      [0, 0, '#322b30', '#baa47e'],
      [256, 256, '#4e3028', '#191f25'],
    ] as const) {
      disk(x, y, 128, a)
      disk(x, y, 106, '#fff9e8')
      disk(x, y, 92, b)
      disk(x, y, 50, '#fff6df')
    }
    rect(135, 0, 12, 105, '#191f25')
    rect(135, 99, 121, 13, '#191f25')
    rect(158, 0, 68, 82, '#704539')
    rect(18, 156, 78, 100, '#28282d')
    rect(27, 164, 60, 92, '#fffbef')
    rect(35, 173, 44, 83, '#b79878')
  })
  tile('comic', '#192b46', () => {
    rect(5, 6, 246, 244, '#fff3de')
    for (const [x, y, w, h, c] of [
      [12, 14, 137, 123, '#4279cd'],
      [154, 14, 90, 123, '#e9624b'],
      [12, 142, 232, 99, '#f8bc3c'],
    ] as const) {
      rect(x, y, w, h, c)
      for (let j = x + 6; j < x + w - 5; j += 7)
        for (let k = y + 8; k < y + h - 6; k += 7) disk(j, k, 1.2, '#121b3033')
      ctx.fillStyle = '#fffcf2'
      ctx.beginPath()
      ctx.ellipse(x + w * 0.58, y + h * 0.34, w * 0.3, h * 0.17, -0.23, 0, Math.PI * 2)
      ctx.fill()
    }
    for (let i = 0; i < 19; i++) {
      const h = rand() * 40
      rect(12 + i * 12, 241 - h, 10, h, '#233753')
    }
  })
  tile('bands', '#faf7e3', () => {
    ctx.transform(1, 0, -0.46, 1, 0, 0)
    for (let i = 0; i < 8; i++)
      rect(i * 54, 0, 50, s, ['#297e91', '#eca838', '#d35639', '#604b86'][i % 4])
  })
  tile('verdure', '#94a980', () => {
    for (let i = 0; i < 1250; i++)
      disk(
        rand() * 256,
        rand() * 256,
        1 + rand() * 7,
        ['#b1cd75', '#609455', '#375e43', '#719943', '#a8be61'][i % 5],
      )
  })
  tile('wayfinding', '#142c54', () => {
    ctx.textAlign = 'center'
    ctx.font = 'bold 76px Inter, sans-serif'
    ctx.fillStyle = '#fffaf1'
    ctx.fillText('SORTIE', 128, 157, 225)
    rect(0, 227, 256, 12, '#ffc429')
    rect(110, 24, 36, 47, '#ffffff')
    ctx.beginPath()
    ctx.moveTo(71, 47)
    ctx.lineTo(128, 9)
    ctx.lineTo(185, 47)
    ctx.fill()
  })
  function pane(closed: boolean) {
    const glass = ctx.createLinearGradient(0, 0, 45, 210)
    glass.addColorStop(0, '#2d4156')
    glass.addColorStop(0.55, '#7899ae')
    glass.addColorStop(1, '#324656')
    rect(9, 8, 238, 238, '#faf1dc')
    rect(15, 14, 226, 228, '#433e3d')
    ctx.fillStyle = glass
    ctx.fillRect(19, 18, 218, 217)
    for (let i = 0; i < 9; i++) {
      const y = 114 + rand() * 53
      rect(18 + 24 * i, y, 27, 235 - y, '#2333487a')
    }
    for (const x of [19, 199])
      for (let n = 0; n < 5; n++) rect(x + 7 * n, 19, 6, 216, n % 2 ? '#fff5cd70' : '#fffad748')
    rect(19, 52, 218, 6, '#293338')
    rect(19, 48, 218, 5, '#fbedd5')
    rect(124, 48, 8, 186, '#edecdc')
    rect(132, 53, 4, 182, '#293844')
    rect(16, 16, 224, 13, '#161b2470')
    if (closed) {
      for (let j = 0; j < 14; j++) {
        rect(15, 13 + j * 9, 226, 8, '#dcd5c7')
        rect(15, 12 + j * 9, 226, 2, '#9b9686')
      }
      rect(14, 138, 228, 6, '#9d9685')
    }
    rect(1, 238, 254, 13, '#dedfd3')
    rect(0, 238, 256, 3, '#fffae7')
  }
  tile('casement', '#4f4a44', () => pane(false))
  tile('shutter', '#756a5a', () => pane(true))
  tile('door', '#55514a', () => {
    rect(9, 7, 238, 249, '#ddd4bd')
    rect(20, 12, 216, 244, '#2f3738')
    rect(25, 16, 206, 35, '#93a9b5')
    rect(25, 55, 206, 191, '#445056')
    for (const x of [40, 134])
      for (const y of [63, 131, 185]) {
        const h = y === 63 ? 57 : 43
        rect(x, y, 82, h, '#222e35')
        rect(x + 4, y + 2, 74, h - 4, y === 63 ? '#778e92' : '#525e63')
        rect(x + 4, y + h - 3, 73, 2, '#79867f')
      }
    rect(71, 142, 114, 10, '#baa373')
    rect(74, 146, 109, 3, '#4e4f4b')
    rect(27, 139, 8, 22, '#1c2a30')
    rect(30, 143, 23, 4, '#dcc180')
    rect(0, 245, 256, 11, '#aba8a0')
  })
  tile('store', '#2b333c', () => {
    for (const x of [8, 91, 174]) {
      rect(x, 18, 75, 212, '#7995a6')
      rect(x, 88, 75, 125, '#39414c')
      for (let i = 0; i < 3; i++) {
        const y = 108 + i * 35
        rect(x + 2, y, 71, 4, '#e1ccac')
        for (let k = 0; k < 6; k++) {
          const h = 7 + rand() * 12
          rect(x + 5 + k * 11, y - h, 8, h, ['#c16553', '#f1bb5d', '#b7cfc2', '#aa826b'][(k + i) % 4])
        }
      }
      rect(x + 4, 20, 60, 8, '#fff2a3')
      rect(x + 1, 36, 72, 177, '#2c687c46')
      rect(x, 222, 75, 10, '#b7b7b0')
    }
    ctx.transform(1, 0, -0.43, 1, 0, 0)
    for (const x of [63, 93, 215, 289]) rect(x, 18, 16, 199, '#f2fcff43')
  })
  tile('metal', '#ddd9d2', () => {
    for (let x = 0; x < 256; x += 8) {
      rect(x, 0, 3, s, '#f8f6ea')
      rect(x + 3, 0, 1.8, s, '#a8a6a2')
      rect(x + 2, 0, 1.6, s, '#c4c6c6')
      rect(x, 4, 6, rand() * 105, '#60432e21')
    }
    for (const y of [12, 87, 162, 237]) {
      rect(0, y, s, 2, '#61575545')
      for (let x = 0; x < s; x += 16) disk(x + 3, y, 1.4, '#5d6162')
    }
  })
  tile('clerestory', '#2d373e', () => {
    for (let i = 0; i < 8; i++)
      for (let j = 0; j < 3; j++) {
        rect(
          i * 31 + 5,
          j * 80 + 7,
          27,
          74,
          ['#617a88', '#677785', '#567583', '#94a4ae'][(i * 3 + j) % 4],
        )
        rect(i * 31 + 6, j * 80 + 7, 27, 6, '#3346508c')
        rect(i * 31 + 6, j * 80 + 76, 27, 4, '#acb8b675')
      }
  })
  tile('slab', '#bbbbbb', () => stone(64, 46))
  tile('seating', '#5c5b74', () => {
    for (let y = 0; y < s; y += 11)
      for (let x = 0; x < s; x += 13) {
        rect(x + (y % 3) * 2, y, 8, 2, '#b8bfcb6e')
        rect(x, y + 3, 2, 6, '#2026378c')
        if ((x + y) % 11 === 0) rect(x + 4, y + 4, 3, 7, '#e1a18996')
      }
    rect(0, 245, s, 11, '#2529389a')
  })
  tile('route', '#f7f1dc', () => {
    rect(0, 0, s, 34, '#e7b229')
    rect(7, 51, 39, 13, '#364661')
    for (let k = 0; k < 3; k++) {
      const y = 88 + k * 51
      rect(15, y, 225, 10, ['#248963', '#f1ab34', '#4c8bd0'][k])
      for (let i = 0; i < 9; i++) {
        disk(20 + i * 26, y + 4, 6.9, '#354159')
        disk(20 + i * 26, y + 4, 4, '#fff')
        rect(13 + i * 26, y + 20, 16, 3, '#696967')
      }
    }
  })
  const pixels = ctx.getImageData(0, 0, image.width, image.height)
  for (let i = 0; i < pixels.data.length; i += 4) {
    if (i / 4 < s * scale * image.width && (i / 4) % image.width < s * scale) continue
    const grain = (rand() - 0.5) * 18
    for (let j = 0; j < 3; j++) pixels.data[i + j] += grain
  }
  ctx.putImageData(pixels, 0, 0)
  return image
}
let atlas: HTMLCanvasElement | undefined
export function cabPaint() {
  const map = new CanvasTexture((atlas ??= drawAtlas()))
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 4
  return new MeshBasicMaterial({ map, vertexColors: true, side: DoubleSide })
}
