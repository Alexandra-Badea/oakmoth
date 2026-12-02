// node topng.cjs in.ppm out.(png|jpg|webp) [quality]: converts the tracer's PPM with Chromium's canvas
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright')
const fs = require('fs')
const [inp, out, q = '0.9'] = process.argv.slice(2)
const b = fs.readFileSync(inp)
let at = 0, fields = []
while (fields.length < 4) { while (b[at] === 0x20 || b[at] === 0x0a) at++; let s = ''; while (b[at] !== 0x20 && b[at] !== 0x0a) s += String.fromCharCode(b[at++]); fields.push(s) }
at++
const W = +fields[1], H = +fields[2]
const rgb = b.subarray(at)
;(async () => {
  const br = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
  const p = await br.newPage()
  const type = out.endsWith('.png') ? 'image/png' : out.endsWith('.webp') ? 'image/webp' : 'image/jpeg'
  const data = await p.evaluate(async ([b64, W, H, type, q]) => {
    const bin = atob(b64), n = W * H
    const c = document.createElement('canvas'); c.width = W; c.height = H
    const x = c.getContext('2d'), img = x.createImageData(W, H)
    for (let i = 0; i < n; i++) { img.data[i * 4] = bin.charCodeAt(i * 3); img.data[i * 4 + 1] = bin.charCodeAt(i * 3 + 1); img.data[i * 4 + 2] = bin.charCodeAt(i * 3 + 2); img.data[i * 4 + 3] = 255 }
    x.putImageData(img, 0, 0)
    return c.toDataURL(type, q)
  }, [rgb.toString('base64'), W, H, type, +q])
  fs.writeFileSync(out, Buffer.from(data.split(',')[1], 'base64'))
  await br.close()
})()
