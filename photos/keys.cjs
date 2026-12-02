// The laptop's keyboard for the café backdrop: where each key is (keys.json, in centimetres from the
// keyboard's far left corner) and what's printed on it (keys.rgba, laid over the key tops from above).
// A 13-inch laptop's layout: 14.5 keys across, 1.86 cm each. node keys.cjs
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright')
const fs = require('fs'), path = require('path')
const W = 27.0, U = W / 14.5
// [width in keys, what it says, how: c in the middle, n a number under its symbol, l/r small at the
// bottom left/right, f small at the top, a an arrow]
const F = Array.from({ length: 12 }, (_, i) => [1, `F${i + 1}`, 'f'])
const ROWS = [
  { h: 1.0, keys: [[1.5, 'esc', 'l'], ...F, [1, '', 'c']] },
  { h: 1.6, keys: [[1, '~ `', 'n'], ...'!1 @2 £3 $4 %5 ^6 &7 *8 (9 )0 _- +='.split(' ').map((p) => [1, `${p[0]} ${p.slice(1)}`, 'n']), [1.5, 'delete', 'r']] },
  { h: 1.6, keys: [[1.5, 'tab', 'l'], ...'QWERTYUIOP'.split('').map((k) => [1, k, 'c']), [1, '{ [', 'n'], [1, '} ]', 'n'], [1, '| \\', 'n']] },
  { h: 1.6, keys: [[1.8, 'caps lock', 'l'], ...'ASDFGHJKL'.split('').map((k) => [1, k, 'c']), [1, ': ;', 'n'], [1, '" \'', 'n'], [1.7, 'return', 'r']] },
  { h: 1.6, keys: [[2.3, 'shift', 'l'], ...'ZXCVBNM'.split('').map((k) => [1, k, 'c']), [1, '< ,', 'n'], [1, '> .', 'n'], [1, '? /', 'n'], [2.2, 'shift', 'r']] },
  { h: 1.6, keys: [[1, 'fn', 'l'], [1, 'control', 'r'], [1, 'option', 'r'], [1.25, 'command', 'r'], [5, '', 'c'], [1.25, 'command', 'l'], [1, 'option', 'l'], [1, '◀', 'a'], [1, '▲ ▼', 'a'], [1, '▶', 'a']] },
]
const keys = []
let z = 0
for (const row of ROWS) {
  let x = 0
  for (const [u, label, how] of row.keys) { keys.push({ x, z, w: u * U, d: row.h, label, how }); x += u * U }
  z += row.h
}
const D = z, PX = 76
fs.writeFileSync(path.join(__dirname, 'keys.json'), JSON.stringify({ w: W, d: D, keys: keys.map(({ x, z, w, d }) => ({ x: +x.toFixed(3), z: +z.toFixed(3), w: +w.toFixed(3), d })) }))
;(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
  const p = await b.newPage()
  const out = await p.evaluate(({ keys, W, D, PX }) => {
    const c = document.createElement('canvas'); c.width = Math.round(W * PX); c.height = Math.round(D * PX)
    const x = c.getContext('2d')
    x.fillStyle = '#1b1b1d'; x.fillRect(0, 0, c.width, c.height)
    x.fillStyle = '#ecebe8'
    const font = '"Helvetica Neue", "Noto Sans", sans-serif'
    for (const k of keys) {
      const L = k.x * PX, T = k.z * PX, Wd = k.w * PX, H = k.d * PX, cx = L + Wd / 2, cy = T + H / 2
      if (!k.label) continue
      if (k.how === 'c') { x.font = `400 ${PX * 0.42}px ${font}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(k.label, cx, cy + 2) }
      else if (k.how === 'n') { const [a, n] = k.label.split(' '); x.font = `400 ${PX * 0.3}px ${font}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(a, cx, cy - H * 0.18); x.fillText(n, cx, cy + H * 0.2) }
      else if (k.how === 'l' || k.how === 'r') { x.font = `400 ${PX * 0.2}px ${font}`; x.textBaseline = 'alphabetic'; x.textAlign = k.how === 'l' ? 'left' : 'right'; x.fillText(k.label, k.how === 'l' ? L + PX * 0.28 : L + Wd - PX * 0.28, T + H - PX * 0.26) }
      else if (k.how === 'f') { x.font = `400 ${PX * 0.17}px ${font}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(k.label, cx, cy + H * 0.15) }
      else { x.font = `400 ${PX * 0.22}px ${font}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(k.label, cx, cy) }
    }
    return { w: c.width, h: c.height, data: Array.from(x.getImageData(0, 0, c.width, c.height).data) }
  }, { keys, W, D, PX })
  const head = Buffer.alloc(8); head.writeUInt32LE(out.w, 0); head.writeUInt32LE(out.h, 4)
  fs.writeFileSync(path.join(__dirname, 'keys.rgba'), Buffer.concat([head, Buffer.from(out.data)]))
  console.log('keys.rgba', out.w, 'x', out.h, keys.length, 'keys')
  await b.close()
})()
