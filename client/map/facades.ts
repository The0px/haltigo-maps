import { CanvasTexture, DoubleSide, MeshBasicMaterial, SRGBColorSpace } from 'three'
import { columns as count } from '../city/batch'

// One low-contrast surface for each facade width and height class. At city
// scale the mip levels merge the windows into the original wall colour.
export function facades() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128 * count
  const ctx = canvas.getContext('2d', { alpha: false })!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  for (let n = 0; n < 24; n++) {
    ctx.save()
    ctx.translate(((n + 1) % count) * 128, Math.floor((n + 1) / count) * 128)
    const columns = [1, 2, 3, 6, 10][n % 5],
      rows = [2, 3, 5, 1, 8][Math.floor(n / 5)]
    const w = 120 / columns,
      h = 121 / rows
    for (let i = 0; i < columns; i++)
      for (let j = 0; j < rows; j++) {
        const left = 4 + (i + 0.237) * w,
          top = 4 + (j + 0.245) * h
        const door = j === rows - 1 && i === 0 && rows <= 5
        ctx.fillStyle = (n + i + j) % 3 ? '#d4ddee' : '#cbd7e8'
        ctx.fillRect(left, top, w * 0.526, h * (door ? 0.75 : 0.51))
        ctx.fillStyle = '#b9c9dd'
        ctx.fillRect(left, top, w * 0.526, h * 0.095)
        ctx.fillStyle = '#f6fafb'
        ctx.fillRect(left + w * 0.237, top, w * 0.052, h * 0.51)
        ctx.fillStyle = '#c6cfdb'
        if (!door) ctx.fillRect(left - w * 0.04, top + h * 0.55, w * 0.609, h * 0.036)
      }
    ctx.fillStyle = '#dee5e9'
    ctx.fillRect(1, 2, 126, 4)
    ctx.fillStyle = '#c2c7d5'
    ctx.fillRect(1, 122, 126, 5)
    ctx.restore()
  }
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace
  map.anisotropy = 2
  return new MeshBasicMaterial({ map, vertexColors: true, side: DoubleSide })
}
