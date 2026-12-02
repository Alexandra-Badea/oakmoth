// node room.cjs: the room panoramas (final/room-day.ppm.f32 and room-night.ppm.f32, traced with PT_PANO=1)
// as the page's site/room-day.webp and room-night.webp. They keep the light as light: each
// value v is squeezed to v / (1 + v) and gamma-encoded, so a bright window survives in 8 bits, and the page
// undoes it. A little blur first (the page blurs it much more, as a lens would), which also hides the
// tracer's grain and keeps the files small.
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright')
const fs = require('fs'), path = require('path')
const dst = path.join(__dirname, '../site')
const read = (file) => {
  const b = fs.readFileSync(file)
  const W = b.readInt32LE(0), H = b.readInt32LE(4)
  return { W, H, px: new Float32Array(b.buffer.slice(b.byteOffset + 8, b.byteOffset + 8 + W * H * 12)) }
}
// a gaussian of sigma s pixels, wrapping round sideways (the left and right edges meet)
function blur({ W, H, px }, s) {
  const r = Math.ceil(s * 3), k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * s * s)))
  const sum = k.reduce((a, b) => a + b, 0)
  const tmp = new Float32Array(px.length)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
    let v = 0
    for (let i = -r; i <= r; i++) v += k[i + r] * px[(y * W + ((x + i + W) % W)) * 3 + c]
    tmp[(y * W + x) * 3 + c] = v / sum
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let c = 0; c < 3; c++) {
    let v = 0
    for (let i = -r; i <= r; i++) v += k[i + r] * tmp[(Math.min(H - 1, Math.max(0, y + i)) * W + x) * 3 + c]
    px[(y * W + x) * 3 + c] = v / sum
  }
}
;(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
  const p = await b.newPage()
  for (const name of ['room-day', 'room-night']) {
    const img = read(path.join(__dirname, 'final', `${name}.ppm.f32`))
    blur(img, 1.3)
    const { W, H, px } = img
    const rgba = Buffer.alloc(W * H * 4)
    for (let i = 0; i < W * H; i++) {
      for (let c = 0; c < 3; c++) { const v = Math.max(0, px[i * 3 + c]); rgba[i * 4 + c] = Math.round(Math.pow(v / (1 + v), 1 / 2.2) * 255) }
      rgba[i * 4 + 3] = 255
    }
    const data = await p.evaluate(async ([W, H, b64]) => {
      const bytes = Uint8ClampedArray.from(atob(b64), (ch) => ch.charCodeAt(0))
      const c = document.createElement('canvas'); c.width = W; c.height = H
      c.getContext('2d').putImageData(new ImageData(bytes, W, H), 0, 0)
      return c.toDataURL('image/webp', 0.86)
    }, [W, H, rgba.toString('base64')])
    fs.writeFileSync(path.join(dst, `${name}.webp`), Buffer.from(data.split(',')[1], 'base64'))
    console.log(`${name}.webp`, W, 'x', H, Math.round(fs.statSync(path.join(dst, `${name}.webp`)).size / 1024), 'KB')
  }
  await b.close()
})()
