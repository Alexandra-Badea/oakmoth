// node backdrops.cjs: the renders as the videos' backdrops, backdrops/<name>.jpg (and the
// laptop's lit version), with <name>.json: the picture's size, where the screen is (and the page on it), and
// the files
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright')
const fs = require('fs'), path = require('path')
const src = path.join(__dirname, 'final'), dst = path.join(__dirname, '../backdrops')
fs.mkdirSync(dst, { recursive: true })
const sets = [
  { name: 'table-phone', files: [['table-phone.png', 'table-phone.jpg']], screen: 'table-phone-screen.json' },
  { name: 'cafe-desk', files: [['cafe-desk-off.png', 'cafe-desk.jpg'], ['cafe-desk-on.png', 'cafe-desk-lit.jpg']], screen: 'cafe-desk-screen.json', clean: true, smooth: [716, 1100, 1844, 1262, 1.6] },
]
// only some of them: node backdrops.cjs cafe-desk
const only = process.argv.slice(2)
;(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
  const p = await b.newPage()
  for (const set of sets.filter((s) => !only.length || only.includes(s.name))) {
    // clean: the tracer's last sparkles taken out (a pixel far brighter than those round it), and the
    // screen's light on the keys (the lit picture less the dark one) smoothed a little, so it doesn't fizz
    const pngs = set.files.map(([from]) => fs.readFileSync(path.join(src, from)).toString('base64'))
    const out = await p.evaluate(async ({ pngs, clean, smooth }) => {
      const load = async (b64) => { const im = new Image(); im.src = 'data:image/png;base64,' + b64; await im.decode(); const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d'); g.drawImage(im, 0, 0); return { c, g, d: g.getImageData(0, 0, c.width, c.height) } }
      const imgs = await Promise.all(pngs.map(load))
      if (clean) {
        const { c } = imgs[0], W = c.width, H = c.height
        const despeckle = (px) => {
          const src = px.slice(), lum = (i) => src[i] * 0.3 + src[i + 1] * 0.59 + src[i + 2] * 0.11
          for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
            const i = (y * W + x) * 4, ls = []
            for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx || dy) ls.push(lum(i + (dy * W + dx) * 4))
            ls.sort((a, b) => a - b)
            if (lum(i) > ls[4] * 1.35 + 18) for (let k = 0; k < 3; k++) { const v = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) v.push(src[i + (dy * W + dx) * 4 + k]); v.sort((a, b) => a - b); px[i + k] = v[4] }
          }
        }
        despeckle(imgs[0].d.data)
        // smooth: [x0, y0, x1, y1, sigma], a part where the tracer's grain shows on smooth metal, blurred a
        // little (fading in and out at its edges)
        if (smooth) {
          const [x0, y0, x1, y1, sg] = smooth, px = imgs[0].d.data, r = Math.ceil(sg * 3)
          const kern = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sg * sg))), ks = kern.reduce((a, b) => a + b, 0)
          const src = px.slice(), tmp = new Float32Array(px.length)
          for (let y = y0 - r; y < y1 + r; y++) for (let x = x0; x < x1; x++) for (let k = 0; k < 3; k++) { let v = 0; for (let j = -r; j <= r; j++) v += kern[j + r] * src[(y * W + x + j) * 4 + k]; tmp[(y * W + x) * 4 + k] = v / ks }
          for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
            const edge = Math.min(1, Math.min(x - x0, x1 - x, y - y0, y1 - y) / 22)
            for (let k = 0; k < 3; k++) { let v = 0; for (let j = -r; j <= r; j++) v += kern[j + r] * tmp[((y + j) * W + x) * 4 + k]; const i = (y * W + x) * 4 + k; px[i] = src[i] + (v / ks - src[i]) * edge }
          }
        }
        if (imgs[1]) {
          const off = imgs[0].d.data, on = imgs[1].d.data, n = W * H
          const diff = new Float32Array(n * 3)
          for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) diff[i * 3 + k] = on[i * 4 + k] - off[i * 4 + k]
          const r = 6, s = 2.5, kern = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * s * s))), sum = kern.reduce((a, b) => a + b, 0)
          const tmp = new Float32Array(n * 3)
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 3; k++) { let v = 0; for (let j = -r; j <= r; j++) v += kern[j + r] * diff[(y * W + Math.min(W - 1, Math.max(0, x + j))) * 3 + k]; tmp[(y * W + x) * 3 + k] = v / sum }
          for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 3; k++) { let v = 0; for (let j = -r; j <= r; j++) v += kern[j + r] * tmp[(Math.min(H - 1, Math.max(0, y + j)) * W + x) * 3 + k]; on[(y * W + x) * 4 + k] = Math.max(0, Math.min(255, off[(y * W + x) * 4 + k] + v / sum)) }
        }
        for (const im of imgs) im.g.putImageData(im.d, 0, 0)
      }
      return imgs.map((im) => im.c.toDataURL('image/jpeg', 0.9))
    }, { pngs, clean: !!set.clean, smooth: set.smooth })
    set.files.forEach(([, to], i) => fs.writeFileSync(path.join(dst, to), Buffer.from(out[i].split(',')[1], 'base64')))
    const s = JSON.parse(fs.readFileSync(path.join(src, set.screen), 'utf8'))
    const pts = (c) => c.map(([x, y]) => [+x.toFixed(2), +y.toFixed(2)])
    // page: where the web page itself is, below the browser's bars (for zooming into it)
    const json = { w: s.w, h: s.h, corners: pts(s.corners), ...(s.page ? { page: pts(s.page) } : {}), images: { off: set.files[0][1], ...(set.files[1] ? { on: set.files[1][1] } : {}) } }
    fs.writeFileSync(path.join(dst, `${set.name}.json`), JSON.stringify(json, null, 2) + '\n')
  }
  await b.close()
  for (const f of fs.readdirSync(dst)) console.log(f, Math.round(fs.statSync(path.join(dst, f)).size / 1024), 'KB')
})()
