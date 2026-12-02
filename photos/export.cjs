// node export.cjs: the photos for site/, from final/*.png, as WebP (and og.jpg) at the sizes
// the page uses. Crops are [x, y, w, h] in the render's pixels.
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright')
const fs = require('fs'), path = require('path')
const src = path.join(__dirname, 'final'), dst = path.join(__dirname, '../site')
fs.mkdirSync(path.join(dst, 'turn'), { recursive: true })
const jobs = [
  ['hero-unlit.png', 'hero-unlit.webp', null, null, 0.8],
  ['hero-lit.png', 'hero-lit.webp', null, null, 0.8],
  ['night.png', 'night.webp', null, null, 0.8],
  ['studio.png', 'studio.webp', null, null, 0.8],
  ['closeup.png', 'evening.webp', [0, 200, 900, 600], null, 0.82],
  ...['fig', 'bonfire', 'orange', 'linen'].map((id) => [`product-${id}.png`, `${id}.webp`, null, null, 0.8]),
  ['collection.png', 'set.webp', [403, 0, 675, 844], null, 0.82],
  ['collection.png', 'collection.webp', null, null, 0.8],
  ['collection.png', 'og.jpg', [0, 28, 1500, 787], [1200, 630], 0.85],
  ...Array.from({ length: 36 }, (_, i) => { const n = String(i).padStart(2, '0'); return [`turn-${n}.png`, `turn/${n}.webp`, null, null, 0.76] }),
]
;(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
  const p = await b.newPage()
  let total = 0
  for (const [from, to, crop, size, q] of jobs) {
    const b64 = fs.readFileSync(path.join(src, from)).toString('base64')
    const data = await p.evaluate(async ([b64, crop, size, q, type]) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode()
      const [x, y, w, h] = crop || [0, 0, img.naturalWidth, img.naturalHeight]
      const [W, H] = size || [w, h]
      const c = document.createElement('canvas'); c.width = W; c.height = H
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, x, y, w, h, 0, 0, W, H)
      return c.toDataURL(type, q)
    }, [b64, crop, size, q, to.endsWith('.jpg') ? 'image/jpeg' : 'image/webp'])
    fs.writeFileSync(path.join(dst, to), Buffer.from(data.split(',')[1], 'base64'))
    total += fs.statSync(path.join(dst, to)).size
  }
  console.log(jobs.length, 'files,', Math.round(total / 1024), 'KB')
  await b.close()
})()
