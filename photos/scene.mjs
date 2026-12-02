// The photographs of Oakmoth, as scenes for pt.c:  node scene.mjs <shot> <out.bin> [w h spp]
import { readFileSync } from 'node:fs'
import { Scene, T, M, F, hex, lathe, arc, box, sheet, tube, sphere, transform, loadImage, extrude, roundSlab, chain, picture } from './geo.mjs'
import { writeFileSync } from 'node:fs'

const here = new URL('.', import.meta.url).pathname
const SCENTS = JSON.parse(readFileSync(here + 'scents.json', 'utf8'))
const scent = (id) => SCENTS.find((s) => s.id === id)

// ---------- small noise for the cloth ----------
const h2 = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s) }
const vn = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
  const a = h2(xi, yi), b = h2(xi + 1, yi), c = h2(xi, yi + 1), d = h2(xi + 1, yi + 1)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}
const fbm2 = (x, y, o = 4) => { let s = 0, a = 0.5; for (let i = 0; i < o; i++) { s += a * vn(x, y); x *= 2.03; y *= 2.03; a *= 0.5 } return s }

// ---------- The jar ----------
const R = 4.2, H = 8.8, WALL = 0.32, BASE = 0.8
const RI = R - WALL
function jarGlass() {
  const p = [[0, 0.05], [R - 0.55, 0.0], ...arc(R - 0.55, 0.55, 0.55, -Math.PI / 2, 0, 10).slice(1), [R, H - 0.16], ...arc(R - 0.16, H - 0.16, 0.16, 0, Math.PI, 10).slice(1), [RI, BASE + 0.35], ...arc(RI - 0.35, BASE + 0.35, 0.35, 0, -Math.PI / 2, 8).slice(1), [0, BASE]]
  return lathe(p, 128, { smooth: 40 })
}
function waxBody(top) {
  const r = RI - 0.015
  const p = [[0, BASE + 0.01], [r - 0.33, BASE + 0.01], ...arc(r - 0.33, BASE + 0.34, 0.33, -Math.PI / 2, 0, 8).slice(1), [r, top]]
  for (let i = 1; i <= 16; i++) { const rr = r * (1 - i / 16); p.push([rr, top - 0.09 * (1 - (rr / r) ** 2) - 0.02 * Math.sin(i)]) }
  return lathe(p, 112, { smooth: 50 })
}
const waxTopAt = (rr, top) => top - 0.09 * (1 - (rr / (RI - 0.015)) ** 2)

// adds a candle; returns the flame's centre (or null)
function candle(sc, mats, { x = 0, z = 0, ry = 0, id = 'orange', lit = false, label = true, waxTop = 6.9, lid = false, scale = 1, burnt = lit } = {}) {
  const s = scent(id)
  const xf = transform({ t: [x, 0, z], ry, s: scale })
  const tint = s.glass
  // the colour per cm inside the glass (Beer's law), from the tint of one wall
  const absorb = tint.map((t) => -Math.log(Math.max(t, 1e-3)) / WALL)
  const glass = sc.mat({ type: M.GLASS, ior: 1.52, absorb, flags: F.THIN, shadowTint: tint.map((t) => Math.sqrt(t)) })
  sc.add(jarGlass(), glass, xf)
  const waxTex = sc.tex(T.WAX, [...hex(s.wax), 3.0])
  const flameAt = [0, waxTop + 1.05 + 0.75, 0]
  const flameWorld = xf.point(flameAt)
  const wax = sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: waxTex, bump: waxTex, bumpScale: 0.004, rough: 0.5, coat: 0.25, flags: lit ? F.GLOW : 0, emit: lit ? [1.0, 0.5, 0.17] : [0, 0, 0], p: lit ? [...flameWorld, 2.6 * scale, 2.2] : [] })
  sc.add(waxBody(waxTop), wax, xf)
  if (lit) {
    // the melted pool round the wick: wet, glossy and a little darker
    const pool = []
    const pr = 2.5
    for (let i = 0; i <= 20; i++) { const rr = pr * (1 - i / 20); pool.push([rr, waxTopAt(rr, waxTop) + 0.006]) }
    const poolMat = sc.mat({ type: M.COATED, albedo: hex('#d9c49b'), rough: 0.03, coat: 1, flags: F.GLOW, emit: [1.0, 0.45, 0.12], p: [...flameWorld, 2.0 * scale, 3.2] })
    sc.add(lathe(pool, 96, { smooth: 80 }), poolMat, xf)
  }
  // the wick, a little bent, black at the top
  const w0 = waxTopAt(0, waxTop) - 0.05
  const wickC = (t) => [0.08 * Math.sin(t * 2.2), w0 + t * 1.15, 0.05 * t * t]
  const cotton = sc.mat({ type: M.DIFFUSE, albedo: burnt ? hex('#3a332b') : hex('#d8d0c2'), rough: 0.9 })
  sc.add(tube((t) => wickC(t * 0.7), () => 0.06, 10, 10), cotton, xf)
  const char = sc.mat({ type: M.DIFFUSE, albedo: hex('#141210'), rough: 0.9 })
  sc.add(tube((t) => wickC(0.7 + t * 0.3), (t) => 0.062 + 0.012 * Math.sin(t * Math.PI), 6, 10), char, xf)
  if (lit) {
    const ember = sc.mat({ type: M.EMISSIVE, emit: [6, 1.6, 0.25] })
    sc.add(sphere(0.055, 10), ember, transform({ t: xf.point(wickC(1)), s: scale }))
    // the flame: a soft outer shell and a bright core, both only seen, not in the way of light
    const shape = (h, rmax, ap) => Array.from({ length: 25 }, (_, i) => { const t = i / 24; return [rmax * Math.pow(Math.sin(Math.PI * Math.pow(t, ap)), 0.95) * (1 - 0.1 * t), h * t] })
    const flameTex = sc.tex(T.FLAME)
    const outer = sc.mat({ type: M.PASS, emit: [7, 5.2, 3.2], tex: flameTex })
    const core = sc.mat({ type: M.PASS, emit: [14, 11, 7], tex: flameTex })
    const base = [wickC(1)[0], w0 + 0.75, wickC(1)[2]]
    sc.add(lathe(shape(2.5, 0.4, 0.62), 32, { smooth: 90 }), outer, { point: (p) => xf.point([p[0] + base[0], p[1] + base[1], p[2] + base[2]]), normal: xf.normal })
    sc.add(lathe(shape(1.5, 0.2, 0.6), 24, { smooth: 90 }), core, { point: (p) => xf.point([p[0] + base[0], p[1] + base[1] + 0.25, p[2] + base[2]]), normal: xf.normal })
    sc.sphs.push({ c: flameWorld, r: 0.3 * scale, e: [1.0 * 520, 0.62 * 520, 0.3 * 520] })
  }
  if (label) {
    const img = loadImage(here + `label-${id}.rgba`)
    const paper = sc.tex(T.PAPER, [...hex(s.paper)], img)
    const bumpT = sc.tex(T.PAPER, [1, 1, 1])
    const lab = sc.mat({ type: M.DIFFUSE, albedo: [1, 1, 1], tex: paper, bump: bumpT, bumpScale: 0.0015, rough: 0.8 })
    const half = 8 / (2 * (R + 0.012))
    sc.add(lathe([[R + 0.012, 2.3], [R + 0.012, 6.3]], 64, { a0: -half, a1: half, smooth: 90 }), lab, xf)
  }
  if (lid) {
    const oak = sc.tex(T.WOOD, [...hex('#b58a5a'), ...hex('#7a5532'), 0, 9])
    const lidMat = sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: oak, bump: oak, bumpScale: 0.002, rough: 0.45, coat: 0.35 })
    sc.add(lidMesh(), lidMat, transform({ t: xf.point([0, H + 0.02, 0]), ry, s: scale }))
  }
  return lit ? flameWorld : null
}
function lidMesh() {
  const r = R + 0.06
  return lathe([[0, 0], [r - 0.25, 0], ...arc(r - 0.25, 0.25, 0.25, -Math.PI / 2, 0, 6).slice(1), [r, 0.85], ...arc(r - 0.25, 0.85, 0.25, 0, Math.PI / 2, 6).slice(1), [0, 1.1]], 96, { smooth: 40 })
}

// ---------- The room ----------
function table(sc, { color = '#a77c52', dark = '#6d4a2c', y = 0, planks = 0 } = {}) {
  const w = sc.tex(T.WOOD, [...hex(color), ...hex(dark), planks, 3.5])
  const m = sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: w, bump: w, bumpScale: 0.004, rough: 0.42, coat: 0.3 })
  sc.add(box([-90, y - 4, -60], [90, y, 40]), m)
}
function wall(sc, { z = -36, color = '#e8e0d4' } = {}) {
  const p = sc.tex(T.PLASTER, [...hex(color), 0.08])
  const m = sc.mat({ type: M.DIFFUSE, albedo: [1, 1, 1], tex: p, bump: p, bumpScale: 0.003 })
  sc.add(box([-150, -10, z - 2], [150, 160, z]), m)
}
function linen(sc, { x0 = -40, x1 = 34, z0 = -35.5, z1 = 26, color = '#d9cdb9', color2 = '#cbbca4', y = 0.06, folds = 1, flat = [] } = {}) {
  const t = sc.tex(T.LINEN, [...hex(color), 11, ...hex(color2)])
  const m = sc.mat({ type: M.DIFFUSE, albedo: [1, 1, 1], tex: t, bump: t, bumpScale: 0.0012 })
  const fn = (x, z) => {
    let h = 0.22 * fbm2(x * 0.12, z * 0.12, 3)
    // soft folds: one along the back, two loose ones across the front, small creases everywhere
    h += 1.1 * Math.exp(-(((z - z0 - 4) / 2.2) ** 2)) * (0.55 + 0.45 * Math.sin(x * 0.11 + 1))
    h += 0.5 * Math.exp(-(((x - x1 + 8 - 0.25 * z) / 1.9) ** 2)) * smooth01((z - z0) / 30)
    h += 0.42 * Math.exp(-(((z - 15 + 0.22 * x) / 1.6) ** 2))
    h += 0.3 * Math.exp(-(((z - 20 - 0.1 * x) / 1.1) ** 2))
    h += 0.16 * (fbm2(x * 0.45 + 3, z * 0.3 + 7, 3) - 0.5)
    // flat where things stand
    let keep = 1
    for (const [fx, fz, fr] of flat) keep *= 1 - Math.exp(-(((x - fx) ** 2 + (z - fz) ** 2) / (fr * fr)))
    return y + Math.max(0, h * folds) * (0.12 + 0.88 * keep)
  }
  sc.add(sheet(x0, x1, z0, z1, 190, 150, fn), m)
  return fn
}
const smooth01 = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t) }
function dish(sc, { x = 0, z = 0, y = 0, matches = 3, burnt = 1 } = {}) {
  const sp = sc.tex(T.SPECKLE, [...hex('#e9e1d3'), ...hex('#4a3b2e'), 7.5, 0.42])
  const m = sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: sp, bump: sp, bumpScale: 0.002, rough: 0.18, coat: 1 })
  const p = [[0, 0.02], [1.9, 0], ...arc(1.9, 0.5, 0.5, -Math.PI / 2, -0.2, 6).slice(1), [3.3, 0.95], ...arc(3.3 - 0.12, 0.95, 0.12, 0, Math.PI, 6).slice(1), [2.2, 0.55], [0, 0.42]]
  sc.add(lathe(p, 96, { smooth: 50 }), m, transform({ t: [x, y, z] }))
  const wood = sc.mat({ type: M.DIFFUSE, albedo: hex('#d9c09a'), rough: 0.8 })
  const head = sc.mat({ type: M.COATED, albedo: hex('#7d2416'), rough: 0.6, coat: 0.2 })
  const used = sc.mat({ type: M.DIFFUSE, albedo: hex('#1b1714'), rough: 0.9 })
  const ang = [0.35, -0.25, 1.2, 0.9]
  for (let i = 0; i < matches; i++) {
    const a = ang[i], cx = x - 0.4 + i * 0.5, cz = z - 0.2 + i * 0.35
    const xf = transform({ t: [cx, y + 0.5 + i * 0.22, cz], ry: a, rz: 0.03 * i })
    sc.add(box([-2.4, -0.11, -0.11], [2.4, 0.11, 0.11]), i < burnt ? sc.mat({ type: M.DIFFUSE, albedo: hex('#2a221b'), rough: 0.9 }) : wood, xf)
    sc.add(sphere(0.2, 10), i < burnt ? used : head, transform({ t: xf.point([2.55, 0, 0]), s: [1.3, 0.85, 0.85] }))
  }
}

// ---------- Shots ----------
const shots = {}
function base(sc, { window = 14, warm = 1 } = {}) {
  sc.env = { top: [0.05, 0.048, 0.046], horizon: [0.05, 0.046, 0.042], bottom: [0.02, 0.018, 0.016] }
  // a big window to the left and a little behind, like a kitchen table in the afternoon
  if (window > 0) sc.quads.push({ c: [-60, 12, -46], a: [0, 90, 0], b: [0, 0, 70], e: [window, window * 0.965, window * 0.92 * warm], visible: false })
  // the room's ceiling and the rest of the window, as a soft light from above
  if (window > 0) sc.quads.push({ c: [-40, 120, -30], a: [80, 0, 0], b: [0, 0, 60], e: [window * 0.06, window * 0.058, window * 0.055], visible: false })
}
// a sunny window behind the camera, to the left: its panes fall on the wall as soft shadows
function sun(sc, { at = [-70, 64, 66], to = [0, 14, -36], size = 2.2, power = 3600, frame = true } = {}) {
  const d = [to[0] - at[0], to[1] - at[1], to[2] - at[2]], l = Math.hypot(...d)
  const n = d.map((v) => v / l)
  const side = (() => { const c = [n[2], 0, -n[0]]; const k = Math.hypot(...c); return c.map((v) => v / k) })()
  const up = [side[1] * n[2] - side[2] * n[1], side[2] * n[0] - side[0] * n[2], side[0] * n[1] - side[1] * n[0]]
  // a = side, b = up gives a normal of side x up = -n (away from the room), so swap
  const a = up.map((v) => v * size), b = side.map((v) => v * size)
  // the window's frame and bars, part of the way to the room
  const k = 0.55, gc = [at[0] + d[0] * k, at[1] + d[1] * k, at[2] + d[2] * k]
  const gobo = frame ? { c: gc, u: side.map((v) => v * 26), v: up.map((v) => v * 34), bar: 1.4 } : null
  sc.quads.push({ c: [at[0] - (a[0] + b[0]) / 2, at[1] - (a[1] + b[1]) / 2, at[2] - (a[2] + b[2]) / 2], a, b, e: [power, power * 0.86, power * 0.66], visible: false, gobo })
}
shots['hero'] = (sc, { lit }) => {
  base(sc, { window: lit ? 3 : 10 })
  if (!lit) sun(sc, {})
  table(sc)
  wall(sc)
  linen(sc, { flat: [[1.5, 0, 6.5], [-5, 11, 5], [10.5, -5.5, 6.5], [-10, -16, 6.5]] })
  candle(sc, null, { x: 1.5, z: 0, ry: -0.12, id: 'orange', lit, waxTop: 7.5 })
  dish(sc, { x: -5, z: 11, y: 0.05, matches: 3, burnt: lit ? 1 : 0 })
  sc.add(lidMesh(), sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: sc.tex(T.WOOD, [...hex('#b58a5a'), ...hex('#7a5532'), 0, 9]), rough: 0.45, coat: 0.35 }), transform({ t: [10.5, 0.06, -5.5], rz: 0, ry: 0.4 }))
  // a second candle further back, out of focus
  candle(sc, null, { x: -10, z: -16, ry: 0.5, id: 'fig', lit, label: true, waxTop: 6.2 })
  const focusAt = [1.5, 4.4, 4.2], pos = [11, 17, 60]
  sc.cam = { ...sc.cam, pos, target: [0.5, 5.6, -1], fov: 26, aperture: 0.38, focus: Math.hypot(pos[0] - focusAt[0], pos[1] - focusAt[1], pos[2] - focusAt[2]), exposure: lit ? 1.75 : 0.95, maxDepth: 12 }
  sc.post = { ...sc.post, bloom: lit ? 0.26 : 0, threshold: 1.6, vignette: lit ? 0.42 : 0.3, grain: 0.012, wb: lit ? [1.0, 0.96, 0.9] : [1.0, 0.99, 0.97], clampInd: 6, contrast: 1.04, lift: 0.01 }
}


// a seamless paper backdrop: floor, a curve, and up
function sweep(sc, { color = '#e6dccd', z = -24, r = 18, w = 200 } = {}) {
  const prof = [[60, 0]]
  for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI / 2; prof.push([z + r - r * Math.sin(a), r - r * Math.cos(a)]) }
  prof.push([z, 140])
  const p = sc.tex(T.PLASTER, [...hex(color), 0.05])
  const m = sc.mat({ type: M.DIFFUSE, albedo: [1, 1, 1], tex: p })
  // walking from the front to the back and up, the profile's right-hand side faces the room
  sc.add(extrude(prof, -w / 2, w / 2, 1).map((t) => ({ ...t, n: t.n.map((n) => [0, Math.abs(n[1]) > 1e-6 || Math.abs(n[2]) > 1e-6 ? n[1] : 1, n[2]]) })), m)
}
// a big soft box (key) and a fill, for studio shots
function studio(sc, { key = 9, fill = 0.25, warm = 1 } = {}) {
  sc.env = { top: [0.06, 0.058, 0.055], horizon: [0.07, 0.066, 0.062], bottom: [0.03, 0.028, 0.026] }
  sc.quads.push({ c: [-55, 8, -30], a: [0, 70, 0], b: [0, 0, 70], e: [key, key * 0.97, key * 0.93 * warm], visible: false })
  sc.quads.push({ c: [55, 8, 40], a: [0, 0, -70], b: [0, 60, 0], e: [key * fill, key * fill * 0.98, key * fill * 0.96], visible: false })
  sc.quads.push({ c: [-30, 90, -20], a: [60, 0, 0], b: [0, 0, 50], e: [key * 0.12, key * 0.12, key * 0.115], visible: false })
}
function orangeFruit(sc, { x, z, r = 3.6, ry = 0 }) {
  const peel = sc.tex(T.WAX, [...hex('#e2781c'), 14])
  const m = sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: peel, bump: peel, bumpScale: 0.02, rough: 0.38, coat: 0.6 })
  const prof = []
  for (let i = 0; i <= 28; i++) { const a = -Math.PI / 2 + (Math.PI * i) / 28; prof.push([r * Math.cos(a), r * 0.94 * (1 + Math.sin(a))]) }
  sc.add(lathe(prof, 64, { smooth: 90 }), m, transform({ t: [x, 0, z], ry }))
  const stem = sc.mat({ type: M.DIFFUSE, albedo: hex('#5d6b3a') })
  sc.add(sphere(0.32, 10), stem, transform({ t: [x, r * 1.86, z], s: [1, 0.5, 1] }))
}
function fig(sc, { x, z, ry = 0, s = 1, rz = 0.18 }) {
  const skin = sc.tex(T.SPECKLE, [...hex('#4a2838'), ...hex('#86606c'), 9, 0.5])
  const m = sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: skin, bump: skin, bumpScale: 0.004, rough: 0.5, coat: 0.25 })
  const prof = []
  const R0 = 2.25
  for (let i = 0; i <= 14; i++) { const a = -Math.PI / 2 + (i / 14) * (Math.PI / 2 + 0.35); prof.push([R0 * Math.cos(a), R0 + R0 * Math.sin(a)]) }
  const y0 = prof[prof.length - 1][1], r0 = prof[prof.length - 1][0]
  for (let i = 1; i <= 14; i++) { const t = i / 14; prof.push([Math.max(0.28, r0 * (1 - Math.pow(t, 1.35))), y0 + t * 2.6]) }
  prof.push([0.22, y0 + 3.0], [0, y0 + 3.05])
  sc.add(lathe(prof, 48, { smooth: 60 }), m, transform({ t: [x, 0, z], ry, rz, s }))
  const stem = sc.mat({ type: M.DIFFUSE, albedo: hex('#6b5a3a') })
  sc.add(tube((t) => [0, y0 + 2.95 + 0.6 * t, 0.1 * t], () => 0.13, 4, 8), stem, transform({ t: [x, 0, z], ry, rz, s }))
}
function log(sc, { x, z, ry = 0 }) {
  const bark = sc.tex(T.SPECKLE, [...hex('#e4ded4'), ...hex('#35302a'), 2.2, 0.44])
  const m = sc.mat({ type: M.DIFFUSE, albedo: [1, 1, 1], tex: bark, bump: bark, bumpScale: 0.01 })
  sc.add(tube((t) => [-5 + 10 * t, 1.5, 0], () => 1.5, 4, 24), m, transform({ t: [x, 0, z], ry }))
  const end = sc.tex(T.WOOD, [...hex('#d8b78a'), ...hex('#9b7448'), 0, 14])
  const em = sc.mat({ type: M.DIFFUSE, albedo: [1, 1, 1], tex: end })
  for (const ex of [-5, 5]) sc.add(lathe([[0, 0], [1.5, 0]].map(([r, y]) => [r, y]), 24, { smooth: 90 }).map((t) => t), em, transform({ t: [x + Math.cos(ry) * ex, 1.5, z - Math.sin(ry) * ex], rz: ex < 0 ? Math.PI / 2 : -Math.PI / 2, ry }))
}
function napkin(sc, { x, z, ry = 0 }) {
  // two folded linen napkins, one on the other
  const t1 = sc.tex(T.LINEN, [...hex('#d8ccb7'), 13, ...hex('#cdbfa8')]), t2 = sc.tex(T.LINEN, [...hex('#f1ece3'), 13, ...hex('#e6dfd2')])
  const m1 = sc.mat({ type: M.DIFFUSE, albedo: [1, 1, 1], tex: t1, bump: t1, bumpScale: 0.0014 })
  const m2 = sc.mat({ type: M.DIFFUSE, albedo: [1, 1, 1], tex: t2, bump: t2, bumpScale: 0.0014 })
  const xf = transform({ t: [x, 0, z], ry })
  sc.add(roundedSlab(11, 0.9, 9), m1, xf)
  sc.add(roundedSlab(10.4, 0.8, 8.4), m2, transform({ t: [x, 0.88, z], ry: ry + 0.12 }))
}
function roundedSlab(w, h, d) {
  // a slab with round sides along its length, like folded cloth
  const prof = []
  for (let i = 0; i <= 10; i++) { const a = -Math.PI / 2 + (Math.PI * i) / 10; prof.push([d / 2 - h / 2 + (h / 2) * Math.cos(a), h / 2 + (h / 2) * Math.sin(a)]) }
  const top = [], out = []
  const ext = extrude([[-d / 2 + h / 2, h], ...prof.map(([zz, y]) => [zz, y]).reverse().slice(0, 0), [d / 2 - h / 2, h]], -w / 2, w / 2, 1)
  void top; void out
  const side = (sgn) => extrude(prof.map(([zz, y]) => [sgn * zz, y]), -w / 2, w / 2, 1)
  return [...ext, ...side(1), ...side(-1), ...box([-w / 2, 0, -d / 2 + h / 2], [w / 2, h, d / 2 - h / 2])]
}
shots['night'] = (sc) => {
  sc.env = { top: [0.004, 0.004, 0.005], horizon: [0.004, 0.004, 0.005], bottom: [0.002, 0.002, 0.002] }
  sc.quads.push({ c: [-60, 20, -40], a: [0, 60, 0], b: [0, 0, 50], e: [0.5, 0.55, 0.75], visible: false })
  table(sc, { color: '#5c4030', dark: '#2e1f15' })
  wall(sc, { z: -30, color: '#b9aa98' })
  candle(sc, null, { x: 3, z: 2, ry: -0.2, id: 'orange', lit: true, waxTop: 6.6 })
  candle(sc, null, { x: -7.2, z: -6, ry: 0.4, id: 'bonfire', lit: true, waxTop: 5.4 })
  candle(sc, null, { x: 12.5, z: -12, ry: -0.6, id: 'fig', lit: true, waxTop: 7.2, label: true })
  dish(sc, { x: -4, z: 12, y: 0, matches: 4, burnt: 3 })
  const pos = [9, 19, 74], f = [3, 4.4, 6.2]
  sc.cam = { ...sc.cam, pos, target: [1.5, 5.6, -3], fov: 27, aperture: 0.42, focus: Math.hypot(pos[0] - f[0], pos[1] - f[1], pos[2] - f[2]), exposure: 2.6, maxDepth: 12 }
  sc.post = { ...sc.post, bloom: 0.34, threshold: 1.3, vignette: 0.55, grain: 0.016, wb: [1.0, 0.95, 0.88], clampInd: 5, contrast: 1.06, lift: 0.012 }
}
const SWEEP = { fig: '#d9dccb', bonfire: '#d8d2ca', orange: '#ead6bf', linen: '#e9e4dc' }
shots['collection'] = (sc) => {
  studio(sc, { key: 9 })
  sweep(sc, { color: '#e7ddcf', z: -22 })
  const ids = ['fig', 'bonfire', 'orange', 'linen']
  ids.forEach((id, i) => candle(sc, null, { x: -15.6 + i * 10.4, z: i % 2 ? -1.2 : 0.8, ry: (i - 1.5) * 0.08, id, lit: false, waxTop: 7.4 }))
  const pos = [0, 11.5, 55], f = [0, 4.4, 4.5]
  sc.cam = { ...sc.cam, pos, target: [0, 5.4, 0], fov: 24, aperture: 0.25, focus: Math.hypot(pos[0] - f[0], pos[1] - f[1], pos[2] - f[2]), exposure: 1.0, maxDepth: 10 }
  sc.post = { ...sc.post, bloom: 0, vignette: 0.2, grain: 0.01, contrast: 1.03, lift: 0.01 }
}
for (const id of ['fig', 'bonfire', 'orange', 'linen']) {
  shots['product-' + id] = (sc) => {
    studio(sc, { key: 8.5 })
    sweep(sc, { color: SWEEP[id], z: -20 })
    candle(sc, null, { x: 0, z: 0, ry: -0.05, id, lit: false, waxTop: 7.4, lid: true })
    if (id === 'orange') { orangeFruit(sc, { x: 7.6, z: 4.5 }) }
    if (id === 'fig') { fig(sc, { x: 7.2, z: 4.6, ry: 0.4 }); fig(sc, { x: 10.6, z: -1.2, ry: -0.8, s: 0.9, rz: -0.12 }) }
    if (id === 'bonfire') log(sc, { x: 8.2, z: 3.2, ry: 0.9 })
    if (id === 'linen') napkin(sc, { x: 9.5, z: -3.5, ry: -0.35 })
    const pos = [5, 15, 58], f = [0, 4.4, 4.3]
    sc.cam = { ...sc.cam, pos, target: [1.6, 5.7, 0], fov: 24, aperture: 0.28, focus: Math.hypot(pos[0] - f[0], pos[1] - f[1], pos[2] - f[2]), exposure: 1.0, maxDepth: 10 }
    sc.post = { ...sc.post, bloom: 0, vignette: 0.22, grain: 0.01, contrast: 1.03, lift: 0.01 }
  }
}
shots['studio'] = (sc) => {
  base(sc, { window: 9 })
  sun(sc, { at: [-80, 70, 40], to: [0, 8, -20], power: 2600 })
  table(sc, { color: '#b99266', dark: '#80603e', planks: 16 })
  wall(sc, { z: -34, color: '#e9e2d8' })
  const wood = sc.mat({ type: M.DIFFUSE, albedo: hex('#cfb48a'), rough: 0.8 })
  const ids = ['orange', 'fig', 'linen', 'bonfire', 'orange', 'fig']
  ids.forEach((id, i) => {
    const x = -14 + (i % 3) * 10.2, z = i < 3 ? -12 : -1.5
    candle(sc, null, { x, z, ry: i * 0.7, id, lit: false, label: false, waxTop: 7.2 })
    // the wooden bar that holds the wick straight while the wax sets
    sc.add(box([-5.4, 0, -0.35], [5.4, 0.5, 0.35]), wood, transform({ t: [x, H + 0.02, z], ry: 0.15 * (i - 2) }))
  })
  // the pouring jug
  const steel = sc.mat({ type: M.METAL, albedo: hex('#c9c6c0'), rough: 0.28 })
  const jug = lathe([[0, 0], [5.6, 0], ...arc(5.6, 0.6, 0.6, -Math.PI / 2, 0, 5).slice(1), [6.2, 15], [6.4, 15.6], [6.0, 15.6], [5.8, 15], [5.2, 0.6], [0, 0.5]], 96, { smooth: 45 })
  sc.add(jug, steel, transform({ t: [21, 0, -15] }))
  sc.add(tube((t) => [21 + 6.1 + 3.2 * Math.sin(t * Math.PI), 3 + 10 * t, -15], () => 0.55, 20, 12), steel)
  const pos = [10, 34, 72], f = [-4, 6, -1.5]
  sc.cam = { ...sc.cam, pos, target: [1, 4.5, -5], fov: 29, aperture: 0.4, focus: Math.hypot(pos[0] - f[0], pos[1] - f[1], pos[2] - f[2]), exposure: 0.95, maxDepth: 10 }
  sc.post = { ...sc.post, bloom: 0, vignette: 0.3, grain: 0.012, contrast: 1.04, lift: 0.01 }
}
// the jar on its own, for turning by hand: frame i of n
shots['turn'] = (sc, { frame = 0, frames = 36 }) => {
  studio(sc, { key: 8.5 })
  sweep(sc, { color: '#eadcc8', z: -20 })
  candle(sc, null, { x: 0, z: 0, ry: -0.05 + (frame / frames) * Math.PI * 2, id: 'orange', lit: false, waxTop: 7.4 })
  const pos = [0, 14, 52], f = [0, 4.4, 4.3]
  sc.cam = { ...sc.cam, pos, target: [0, 5.2, 0], fov: 22, aperture: 0.2, focus: Math.hypot(pos[0] - f[0], pos[1] - f[1], pos[2] - f[2]), exposure: 1.0, maxDepth: 10 }
  sc.post = { ...sc.post, bloom: 0, vignette: 0.18, grain: 0.008, contrast: 1.03, lift: 0.01 }
}

// close to the lit Orange Blossom in the evening scene: the flame, the melted pool and the rim
shots['closeup'] = (sc) => {
  shots['night'](sc)
  const pos = [8.5, 12.5, 25], f = [3.2, 8.6, 6.0]
  sc.cam = { ...sc.cam, pos, target: [2.8, 7.9, 0], fov: 29, aperture: 0.32, focus: Math.hypot(pos[0] - f[0], pos[1] - f[1], pos[2] - f[2]), exposure: 2.4 }
}


// ---------- A café: the table, a laptop, a phone, coffee, and the room behind (out of focus) ----------
const steel = (sc, rough = 0.25) => sc.mat({ type: M.METAL, albedo: hex('#c9c8c4'), rough })
const ceramic = (sc, c = '#f1ece4') => sc.mat({ type: M.COATED, albedo: hex(c), rough: 0.12, coat: 1 })
function cafeTable(sc) {
  const oak = sc.tex(T.WOOD, [...hex('#b0825a'), ...hex('#6f4b2d'), 11, 2.2])
  sc.add(roundSlab(110, 80, 3, 2, 0.7), sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: oak, bump: oak, bumpScale: 0.004, rough: 0.5, coat: 0.25 }), transform({ t: [0, -3, 0] }))
}
// a latte in a glazed cup on its saucer, with a heart in the milk; a spoon
function latte(sc, { x, z, ry = 0 }) {
  const xf = (o = {}) => transform({ t: [x, 0, z], ry, ...o })
  const prof = (r0, r1, y0, y1, n = 14) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [r0 + (r1 - r0) * (1 - (1 - t) ** 2), y0 + (y1 - y0) * t] })
  sc.add(lathe([[0, 0.02], [5.2, 0], [6.6, 0.45], [7.1, 0.9], [6.9, 1.0], [5.8, 0.75], [2.6, 0.62], [0, 0.6]], 96, { smooth: 45 }), ceramic(sc), xf())
  const outer = prof(2.3, 4.3, 0.9, 7.6), inner = prof(2.0, 4.0, 1.25, 7.5).reverse()
  sc.add(lathe([[0, 0.9], [2.0, 0.9], ...outer, ...arc(4.15, 7.6, 0.15, 0, Math.PI, 6).slice(1), ...inner, [0, 1.25]], 96, { smooth: 40 }), ceramic(sc), xf())
  sc.add(tube((t) => [4.05 + 2.4 * Math.sin(t * Math.PI), 2.6 + 3.9 * t, 0], () => 0.42, 18, 10), ceramic(sc), xf())
  const art = picture(256, 256, (u, v) => {
    const px = (u - 0.5) * 2.6, py = (0.48 - v) * 2.6, r = Math.hypot(u - 0.5, v - 0.5) * 2
    const heart = (px * px + py * py - 1) ** 3 - px * px * py ** 3
    const crema = [107 - 50 * r, 63 - 32 * r, 34 - 18 * r]
    const k = Math.max(0, Math.min(1, -heart * 6))
    return crema.map((c, i) => c + ([239, 227, 207][i] - c) * k)
  })
  const surface = sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: sc.tex(T.IMAGE, [], art), rough: 0.3, coat: 0.6 })
  const disc = []
  for (let i = 0; i < 48; i++) {
    const a0 = (i / 48) * Math.PI * 2, a1 = ((i + 1) / 48) * Math.PI * 2, R = 3.85
    const P = (a) => [R * Math.cos(a), 6.6, R * Math.sin(a)], U = (a) => [0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a)]
    disc.push({ p: [[0, 6.6, 0], P(a1), P(a0)], n: [[0, 1, 0], [0, 1, 0], [0, 1, 0]], uv: [[0.5, 0.5], U(a1), U(a0)] })
  }
  sc.add(disc, surface, xf())
  sc.add(tube((t) => [-3.5 + 9 * t, 1.05 + 0.25 * Math.sin(t * 3), 4.2], (t) => (t < 0.22 ? 0.55 * Math.sin((t / 0.22) * Math.PI) + 0.12 : 0.14), 30, 10), steel(sc), xf())
}
function waterGlass(sc, { x, z }) {
  const g = sc.mat({ type: M.GLASS, ior: 1.5, absorb: [0.02, 0.01, 0.015], flags: F.THIN, shadowTint: [0.9, 0.92, 0.92] })
  sc.add(lathe([[0, 0], [3.1, 0], [3.4, 0.4], [3.75, 11], [3.6, 11], [3.25, 1.2], [0, 1.2]], 96, { smooth: 40 }), g, transform({ t: [x, 0, z] }))
  sc.add(lathe([[0, 1.21], [3.24, 1.21], [3.5, 7.5], [0, 7.5]], 96, { smooth: 40 }), sc.mat({ type: M.GLASS, ior: 1.33, absorb: [0.01, 0.004, 0.003], flags: F.THIN, shadowTint: [0.9, 0.93, 0.95] }), transform({ t: [x, 0, z] }))
}
// A 13-inch laptop like the ones people work on in cafés: 30.4 × 21.5 cm, open to 108 degrees. Returns the
// four corners of its screen (top left, top right, bottom right, bottom left), in the room
function laptop(sc, { x = 0, z = 0, ry = 0 }) {
  const alu = sc.mat({ type: M.METAL, albedo: hex('#c4c5c7'), rough: 0.3 })
  const keys = sc.mat({ type: M.COATED, albedo: hex('#1c1d1f'), rough: 0.55, coat: 0.2 })
  const glassBlack = sc.mat({ type: M.COATED, albedo: [0.004, 0.004, 0.005], rough: 0.015, coat: 1 })
  const at = transform({ t: [x, 0, z], ry })
  sc.add(roundSlab(30.4, 21.5, 1.1, 1.2, 0.35), alu, at)
  // the keyboard: 6 rows; the space bar row has a long key
  const rows = [[14, 1.05], [14, 1.6], [14, 1.6], [13, 1.6], [12, 1.6]]
  let kz = -10.75 + 1.4
  for (const [n, depth] of rows) {
    const kw = 26.6 / n
    for (let i = 0; i < n; i++) sc.add(roundSlab(kw - 0.28, depth - 0.25, 0.12, 0.18, 0.05, 3, 2), keys, chain(transform({ t: [-13.3 + kw * (i + 0.5), 1.1, kz + depth / 2] }), at))
    kz += depth
  }
  const last = [1, 1, 1, 1.3, 5.4, 1.3, 1, 1, 1], tot = last.reduce((a, b) => a + b, 0)
  let kx = -13.3
  for (const u of last) { const kw = (26.6 * u) / tot; sc.add(roundSlab(kw - 0.28, 1.35, 0.12, 0.18, 0.05, 3, 2), keys, chain(transform({ t: [kx + kw / 2, 1.1, kz + 0.68] }), at)); kx += kw }
  sc.add(roundSlab(12.2, 7.6, 0.02, 0.5, 0.01, 6, 1), sc.mat({ type: M.METAL, albedo: hex('#bcbdbf'), rough: 0.2 }), chain(transform({ t: [0, 1.1, 6.4] }), at))
  // the lid, turned up about the hinge; its inside is all glass, black where the screen is off
  const lid = chain(transform({ t: [0, 0, -10.6] }), transform({ rx: (72 * Math.PI) / 180 }), transform({ t: [0, 1.12, -10.62] }), at)
  sc.add(roundSlab(30.4, 21.2, 0.5, 1.2, 0.2), alu, chain(transform({ t: [0, -0.5, 0] }), lid))
  sc.add(roundSlab(30.1, 20.9, 0.02, 1.05, 0.01, 8, 1), glassBlack, chain(transform({ t: [0, 0, 0] }), lid))
  // the screen: 28.6 × 18.6 cm, 0.8 cm under the top edge
  return [[-14.3, -9.8], [14.3, -9.8], [14.3, 8.8], [-14.3, 8.8]].map(([sx, sz]) => lid.point([sx, 0.03, sz]))
}
// a phone lying on its back, screen up: 14.76 × 7.16 cm. Returns its screen's corners
function phone(sc, { x = 0, z = 0, ry = 0 }) {
  const frame = sc.mat({ type: M.METAL, albedo: hex('#8f8c87'), rough: 0.3 })
  const glassBlack = sc.mat({ type: M.COATED, albedo: [0.004, 0.004, 0.005], rough: 0.015, coat: 1 })
  const at = transform({ t: [x, 0, z], ry })
  sc.add(roundSlab(7.16, 14.76, 0.78, 1.05, 0.22), frame, at)
  sc.add(roundSlab(6.98, 14.58, 0.03, 0.97, 0.012, 10, 1), glassBlack, chain(transform({ t: [0, 0.77, 0] }), at))
  return [[-3.27, -7.09], [3.27, -7.09], [3.27, 7.09], [-3.27, 7.09]].map(([sx, sz]) => at.point([sx, 0.81, sz]))
}
// the room behind, far enough to melt: a window, shelves of jars, other tables, plants, bulbs on strings
function cafeRoom(sc, { window = 8 } = {}) {
  const plaster = sc.tex(T.PLASTER, [...hex('#d6c3a8'), 0.02])
  const floor = sc.tex(T.WOOD, [...hex('#6b4a33'), ...hex('#3b281b'), 16, 2])
  sc.add(box([-420, -78, -420], [420, -75, 260]), sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: floor, rough: 0.5, coat: 0.3 }))
  sc.add(box([-420, -80, -392], [420, 260, -390]), sc.mat({ type: M.DIFFUSE, albedo: [1, 1, 1], tex: plaster }))
  sc.add(box([-282, -80, -390], [-280, 260, 260]), sc.mat({ type: M.DIFFUSE, albedo: [1, 1, 1], tex: plaster }))
  sc.quads.push({ c: [-279, -10, -260], a: [0, 150, 0], b: [0, 0, 200], e: [window, window * 1.03, window * 1.1], visible: true })
  const wood = sc.mat({ type: M.COATED, albedo: hex('#4a3122'), rough: 0.5, coat: 0.3 })
  let seed = 7
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  const colors = ['#c9b79c', '#6f8a6a', '#b0603a', '#e8e2d6', '#3f5c6b', '#d9a441', '#8a3a2e']
  for (const y of [-5, 32, 69]) {
    sc.add(box([-200, y, -390], [200, y + 2.5, -360]), wood)
    for (let xx = -190; xx < 190; xx += 14 + rnd() * 16) {
      const h = 10 + rnd() * 16, r = 3 + rnd() * 3
      sc.add(lathe([[0, 0], [r, 0], [r, h * 0.7], [r * (0.35 + rnd() * 0.5), h], [0, h]], 24, { smooth: 60 }), sc.mat({ type: M.COATED, albedo: hex(colors[Math.floor(rnd() * colors.length)]), rough: 0.3, coat: 0.6 }), transform({ t: [xx, y + 2.5, -375] }))
    }
  }
  for (const [tx, tz] of [[-150, -190], [120, -230], [230, -120]]) {
    sc.add(lathe([[0, 0], [38, 0], [38, 3], [0, 3]], 48), wood, transform({ t: [tx, -3, tz] }))
    sc.add(lathe([[0, 0], [3, 0], [3, 72], [0, 72]], 16), wood, transform({ t: [tx, -75, tz] }))
  }
  const leaf = sc.mat({ type: M.DIFFUSE, albedo: hex('#4b6b3a') })
  for (const [px, py, pz, s] of [[-240, -40, -330, 30], [-210, -10, -350, 22], [250, 20, -360, 18], [-120, 75, -372, 10]]) for (let i = 0; i < 9; i++) sc.add(sphere(s * (0.4 + rnd() * 0.4), 10), leaf, transform({ t: [px + (rnd() - 0.5) * s * 1.6, py + rnd() * s * 1.4, pz + (rnd() - 0.5) * s] }))
  // warm bulbs on long flexes, and a string of little lights along the back wall (only seen, as soft discs)
  for (const [bx, by, bz] of [[-95, 80, -210], [25, 92, -270], [140, 76, -180]]) {
    sc.add(sphere(2.6, 12), sc.mat({ type: M.EMISSIVE, emit: [60, 40, 22] }), transform({ t: [bx, by, bz] }))
    sc.sphs.push({ c: [bx, by, bz], r: 2.9, e: [60, 40, 22] })
    sc.add(tube((t) => [bx, by + 2.6 + t * 120, bz], () => 0.25, 2, 6), wood)
  }
  for (let i = 0; i <= 18; i++) { const t = i / 18; sc.add(sphere(0.9, 8), sc.mat({ type: M.EMISSIVE, emit: [90, 62, 34] }), transform({ t: [-230 + 460 * t, 118 - 30 * Math.sin(t * Math.PI), -386] })) }
}
// ---------- The desktop video's café: a 13-inch laptop open on a marble table, seen by whoever sits there ----------
// The laptop is a 13.6-inch one: 30.41 x 21.5 cm, 1.13 cm thick on rubber feet, its keyboard 27 cm across
// with the letters printed on the keys (keys.cjs), a glass trackpad, the lid open to 100 degrees, the
// screen 28.96 x 18.83 cm. Returns the screen's corners (top left, top right, bottom right, bottom left)
// and the lid's transform.
function laptop13(sc, { x = 0, z = 0 } = {}) {
  const alu = sc.mat({ type: M.METAL, albedo: hex('#c8c9cb'), rough: 0.27 })
  const pad = sc.mat({ type: M.METAL, albedo: hex('#bcbdc0'), rough: 0.16 })
  const rubber = sc.mat({ type: M.DIFFUSE, albedo: [0.02, 0.02, 0.02] })
  const glassBlack = sc.mat({ type: M.COATED, albedo: [0.004, 0.004, 0.005], rough: 0.012, coat: 1 })
  const FEET = 0.22, BASE = 1.13, top = FEET + BASE
  for (const [fx, fz] of [[-13, -9], [13, -9], [-13, 9], [13, 9]]) sc.add(lathe([[0, 0], [0.55, 0], [0.55, FEET + 0.05], [0, FEET + 0.05]], 16), rubber, transform({ t: [x + fx, 0, z + fz] }))
  sc.add(roundSlab(30.41, 21.5, BASE, 1.3, 0.32), alu, transform({ t: [x, FEET, z] }))
  // the keys, each where keys.json says, with keys.rgba laid over them from above
  const K = JSON.parse(readFileSync(here + 'keys.json', 'utf8'))
  const kx0 = x - K.w / 2, kz0 = z - 10.75 + 1.05
  const legend = sc.tex(T.PLANAR, [kx0, K.w, kz0, K.d], loadImage(here + 'keys.rgba'))
  const keyM = sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: legend, rough: 0.55, coat: 0.12 })
  // a well round the keys, a shade darker than the case
  sc.add(roundSlab(K.w + 0.5, K.d + 0.5, 0.01, 0.4, 0.005, 6, 1), sc.mat({ type: M.METAL, albedo: hex('#a9aaad'), rough: 0.4 }), transform({ t: [x, top - 0.005, kz0 + K.d / 2] }))
  for (const k of K.keys) sc.add(roundSlab(k.w - 0.22, k.d - 0.22, 0.09, 0.17, 0.035, 3, 2), keyM, transform({ t: [kx0 + k.x + k.w / 2, top, kz0 + k.z + k.d / 2] }))
  sc.add(roundSlab(13.6, 8.6, 0.015, 0.5, 0.008, 6, 1), pad, transform({ t: [x, top, z + 5.55] }))
  // the lid, turned up about the hinge at the back
  const lid = chain(transform({ t: [0, 0, -10.6] }), transform({ rx: (80 * Math.PI) / 180 }), transform({ t: [x, top, z - 10.62] }))
  sc.add(roundSlab(30.41, 21.2, 0.48, 1.3, 0.2), alu, chain(transform({ t: [0, -0.48, 0] }), lid))
  sc.add(roundSlab(30.1, 20.9, 0.02, 1.12, 0.01, 8, 1), glassBlack, lid)
  // the hinge's dark cylinder
  sc.add(tube((t) => [x - 13.5 + 27 * t, top - 0.05, z - 10.45], () => 0.42, 4, 14), sc.mat({ type: M.METAL, albedo: hex('#3b3c3f'), rough: 0.35 }))
  const S = [14.48, -9.8, 9.03]
  return { corners: [[-S[0], S[1]], [S[0], S[1]], [S[0], S[2]], [-S[0], S[2]]].map(([sx, sz]) => lid.point([sx, 0.03, sz])), lid, screen: { x: S[0], top: S[1], bottom: S[2] } }
}
function marbleTable(sc, { w = 84, d = 66 } = {}) {
  const marble = sc.tex(T.MARBLE, [...hex('#efece7'), ...hex('#8d8882'), 0.2])
  sc.add(roundSlab(w, d, 2.2, 1.2, 0.45), sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: marble, rough: 0.16, coat: 0.7 }), transform({ t: [0, -2.2, 0] }))
  const iron = sc.mat({ type: M.COATED, albedo: hex('#1a1a1a'), rough: 0.4, coat: 0.3 })
  sc.add(lathe([[0, 0], [4, 0], [4, 70], [0, 70]], 24), iron, transform({ t: [0, -75, 0] }))
  sc.add(lathe([[0, 0], [26, 0], [25, 1.5], [0, 2.5]], 48), iron, transform({ t: [0, -75, 0] }))
}
// a little glass bottle with a sprig of eucalyptus
function budVase(sc, { x, z }) {
  const g = sc.mat({ type: M.GLASS, ior: 1.5, absorb: [0.04, 0.02, 0.03], flags: F.THIN, shadowTint: [0.85, 0.88, 0.86] })
  sc.add(lathe([[0, 0], [2.6, 0], [2.9, 0.4], [3, 6], [2.4, 8.5], [1.1, 10], [1.1, 12.5], [1.4, 12.8], [0, 12.8]], 48, { smooth: 40 }), g, transform({ t: [x, 0, z] }))
  const stem = sc.mat({ type: M.DIFFUSE, albedo: hex('#5d6a4e') }), leaf = sc.mat({ type: M.COATED, albedo: hex('#7d9180'), rough: 0.5, coat: 0.15 })
  const path = (t) => [x + 3.5 * t * t, 3 + 25 * t, z - 2 * t * t]
  sc.add(tube(path, () => 0.16 - 0.06 * 0, 14, 5), stem)
  for (let i = 0; i < 11; i++) {
    const p = path(0.36 + i * 0.058), a = i * 2.4 + 0.7, r = 1.35 - i * 0.05
    sc.add(sphere(r, 10), leaf, transform({ t: [p[0] + Math.cos(a) * r * 0.9, p[1] - 0.3, p[2] + Math.sin(a) * r * 0.9], ry: a, rz: 0.35 * Math.cos(a), s: [1, 0.1, 0.78] }))
  }
}
// the café round it, far enough to melt: windows down the left, a counter with an espresso machine and a
// glass case of pastries, shelves with plants and cups, globe lights hanging at different depths, other
// marble tables and bentwood chairs, a big plant in a pot
function cafeInterior(sc) {
  const plaster = sc.tex(T.PLASTER, [...hex('#e9e2d6'), 0.02])
  const wallM = sc.mat({ type: M.DIFFUSE, albedo: [1, 1, 1], tex: plaster })
  const floor = sc.tex(T.WOOD, [...hex('#7a5a3e'), ...hex('#4a3322'), 12, 3])
  sc.add(box([-520, -78, -560], [520, -75, 260]), sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: floor, rough: 0.45, coat: 0.35 }))
  sc.add(box([-520, -80, -562], [520, 260, -556]), wallM)
  sc.add(box([360, -80, -560], [366, 260, 260]), sc.mat({ type: M.DIFFUSE, albedo: hex('#4f5e4f') }))
  sc.add(box([-520, 255, -560], [520, 260, 260]), wallM)
  // the wall behind the camera, darker (it's what the laptop's dark screen reflects)
  sc.add(box([-520, -80, 250], [520, 260, 256]), sc.mat({ type: M.DIFFUSE, albedo: hex('#5c544b') }))
  // the window wall on the left, with tall panes; daylight comes in by them
  const frameM = sc.mat({ type: M.COATED, albedo: hex('#2a2b2b'), rough: 0.4, coat: 0.3 })
  sc.add(box([-306, -80, -560], [-300, -20, 260]), wallM)
  sc.add(box([-306, 200, -560], [-300, 260, 260]), wallM)
  for (let zz = -560; zz <= 260; zz += 90) sc.add(box([-306, -20, zz - 3], [-298, 200, zz + 3]), frameM)
  sc.add(box([-306, 92, -560], [-298, 96, 260]), frameM)
  sc.quads.push({ c: [-299, -20, -560], a: [0, 220, 0], b: [0, 0, 820], e: [6.5, 6.6, 6.9], visible: true })
  // the counter along the back: a wooden front, a marble top, the machine and the case on it
  const oakM = sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: sc.tex(T.WOOD, [...hex('#9a7552'), ...hex('#5e4229'), 9, 3]), rough: 0.45, coat: 0.3 })
  sc.add(box([-180, -75, -430], [300, 28, -380]), sc.mat({ type: M.COATED, albedo: hex('#2e463b'), rough: 0.5, coat: 0.25 }))
  for (let fx = -176; fx < 298; fx += 6) sc.add(box([fx, -70, -380], [fx + 3.2, 24, -378.6]), sc.mat({ type: M.COATED, albedo: hex('#2b4237'), rough: 0.5, coat: 0.25 }))
  sc.add(box([-184, 28, -434], [304, 32, -376]), sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: sc.tex(T.MARBLE, [...hex('#eeebe5'), ...hex('#9a948d'), 0.12]), rough: 0.2, coat: 0.6 }))
  const steel = sc.mat({ type: M.METAL, albedo: hex('#d4d5d7'), rough: 0.12 })
  sc.add(roundSlab(78, 46, 44, 4, 2), steel, transform({ t: [70, 32, -410] }))
  for (const gx of [48, 70, 92]) sc.add(lathe([[0, 0], [3.5, 0], [3.5, 6], [0, 6]], 16), steel, transform({ t: [gx, 52, -386] }))
  for (let i = 0; i < 6; i++) sc.add(lathe([[0, 0], [3.5, 0], [4.2, 6], [0, 6]], 20), sc.mat({ type: M.COATED, albedo: hex('#f2efe9'), rough: 0.25, coat: 0.7 }), transform({ t: [44 + (i % 3) * 9, 76 + Math.floor(i / 3) * 6, -415] }))
  const caseGlass = sc.mat({ type: M.GLASS, ior: 1.5, absorb: [0.01, 0.01, 0.01], flags: F.THIN, shadowTint: [0.9, 0.9, 0.9] })
  sc.add(box([-150, 32, -425], [-50, 72, -382]), caseGlass)
  const bake = sc.mat({ type: M.DIFFUSE, albedo: hex('#b77c3e') })
  for (let i = 0; i < 10; i++) sc.add(sphere(5 + (i % 3), 10), bake, transform({ t: [-140 + i * 9.5, 38, -405 + (i % 2) * 10], s: [1.4, 0.55, 1] }))
  sc.quads.push({ c: [-148, 70, -424], a: [96, 0, 0], b: [0, 0, 40], e: [5, 3.8, 2.6], visible: false })
  // shelves on the back wall: plants, cups and jars
  const shelf = sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: sc.tex(T.WOOD, [...hex('#a98460'), ...hex('#6d4c31'), 0, 6]), rough: 0.45, coat: 0.3 })
  let seed = 23
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  const leaf = sc.mat({ type: M.DIFFUSE, albedo: hex('#56703f') }), pot = sc.mat({ type: M.DIFFUSE, albedo: hex('#b8714c') }), cup = sc.mat({ type: M.COATED, albedo: hex('#f1ede6'), rough: 0.25, coat: 0.7 })
  for (const y of [78, 122]) {
    sc.add(box([-160, y, -556], [280, y + 3, -526]), shelf)
    for (let xx = -150; xx < 270; xx += 26 + rnd() * 22) {
      if (rnd() < 0.45) {
        sc.add(lathe([[0, 0], [6, 0], [7, 10], [0, 10]], 20), pot, transform({ t: [xx, y + 3, -541] }))
        for (let i = 0; i < 9; i++) sc.add(sphere(4 + rnd() * 3, 8), leaf, transform({ t: [xx + (rnd() - 0.5) * 14, y + 14 + rnd() * 12 - (i % 3) * 6, -541 + (rnd() - 0.5) * 8] }))
      } else for (let i = 0; i < 3; i++) sc.add(lathe([[0, 0], [3.6, 0], [4.2, 8], [0, 8]], 16), cup, transform({ t: [xx + i * 9, y + 3, -541] }))
    }
  }
  // globe lights hanging on long flexes, warm
  const globe = sc.mat({ type: M.EMISSIVE, emit: [11, 8, 5.2] }), flex = sc.mat({ type: M.DIFFUSE, albedo: [0.05, 0.04, 0.03] })
  for (const [bx, by, bz] of [[-150, 52, -300], [-40, 66, -350], [70, 46, -230], [190, 58, -320], [-230, 70, -190], [280, 50, -170]]) {
    sc.add(sphere(9, 16), globe, transform({ t: [bx, by, bz] }))
    sc.sphs.push({ c: [bx, by, bz], r: 9.5, e: [11, 8, 5.2] })
    sc.add(tube((t) => [bx, by + 9 + t * 110, bz], () => 0.4, 2, 6), flex)
  }
  // other tables and chairs in the room
  const iron = sc.mat({ type: M.COATED, albedo: hex('#1a1a1a'), rough: 0.4, coat: 0.3 }), chairM = sc.mat({ type: M.COATED, albedo: hex('#3a271a'), rough: 0.45, coat: 0.3 })
  const tabMarble = sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: sc.tex(T.MARBLE, [...hex('#efece7'), ...hex('#8d8882'), 0.2]), rough: 0.18, coat: 0.6 })
  for (const [tx, tz, ry] of [[-190, -330, 0.3], [130, -380, -0.4], [270, -270, 0.2]]) {
    sc.add(lathe([[0, 0], [32, 0], [32, 2.5], [0, 2.5]], 40), tabMarble, transform({ t: [tx, -2.5, tz] }))
    sc.add(lathe([[0, 0], [3.5, 0], [3.5, 72.5], [0, 72.5]], 16), iron, transform({ t: [tx, -75, tz] }))
    for (const a of [ry, ry + 2.6]) {
      const cx = tx + Math.sin(a) * 45, cz = tz + Math.cos(a) * 45
      sc.add(lathe([[0, 0], [21, 0], [21, 3], [0, 3]], 32), chairM, transform({ t: [cx, -30, cz] }))
      for (const l of [0.6, 2.2, 3.8, 5.4]) sc.add(tube((t) => [cx + Math.sin(l) * (17 + 3 * t), -30 - 45 * t, cz + Math.cos(l) * (17 + 3 * t)], () => 1.2, 4, 6), chairM)
      sc.add(tube((t) => [cx + Math.sin(a + Math.PI) * 18 + Math.cos(a) * 20 * Math.cos(t * Math.PI), -27 + 50 * Math.sin(t * Math.PI) ** 0.5, cz + Math.cos(a + Math.PI) * 18 - Math.sin(a) * 20 * Math.cos(t * Math.PI)], () => 1.3, 18, 6), chairM)
    }
  }
  // a big plant in a pot by the windows
  sc.add(lathe([[0, 0], [20, 0], [24, 40], [0, 40]], 32), sc.mat({ type: M.COATED, albedo: hex('#e4ddd2'), rough: 0.5, coat: 0.2 }), transform({ t: [-250, -75, -60] }))
  for (let i = 0; i < 60; i++) sc.add(sphere(7 + rnd() * 7, 8), leaf, transform({ t: [-250 + (rnd() - 0.5) * 70, -20 + rnd() * 130, -60 + (rnd() - 0.5) * 60], s: [1, 0.45, 1] }))
  sc.env = { top: [2.4, 2.6, 2.9], horizon: [3.2, 3.2, 3.15], bottom: [0.4, 0.38, 0.35] }
}
// The desktop video's first shot: the laptop seen straight on, from where you'd sit, so that zooming in
// (a lens zoom: the picture only grows) ends with the web page exactly filling the frame. The page is the
// screen below the browser's bars: 1470 x 827 of the screen's 1470 x 956 points.
shots['cafe-desk'] = (sc, { spill = false } = {}) => {
  cafeInterior(sc)
  marbleTable(sc)
  const L = laptop13(sc, { x: 0, z: -2 })
  latte(sc, { x: 28, z: 8, ry: -0.5 })
  waterGlass(sc, { x: 31, z: -16 })
  candle(sc, null, { x: -28, z: 3, ry: 0.4, id: 'orange', lit: true, waxTop: 6.8 })
  budVase(sc, { x: -31, z: -17 })
  // the camera on the line out of the page's middle, square to the screen, 92 cm away
  const pageTop = L.screen.top + ((L.screen.bottom - L.screen.top) * 129) / 956
  const mid = L.lid.point([0, 0.03, (pageTop + L.screen.bottom) / 2])
  const n = L.lid.normal([0, 1, 0]), up = L.lid.normal([0, 0, -1])
  const D = 92, pos = mid.map((v, i) => v + n[i] * D)
  sc.cam = { ...sc.cam, pos, target: mid, up, fov: 29.4, aperture: 1.0, focus: D, exposure: 1.45, maxDepth: 10 }
  sc.post = { ...sc.post, bloom: 0.25, threshold: 1.5, vignette: 0.28, grain: 0.01, wb: [1.0, 0.97, 0.93], clampInd: 3, contrast: 1.04, lift: 0.01 }
  screens['cafe-desk'] = L.corners
  pages['cafe-desk'] = [[-L.screen.x, pageTop], [L.screen.x, pageTop], [L.screen.x, L.screen.bottom], [-L.screen.x, L.screen.bottom]].map(([sx, sz]) => L.lid.point([sx, 0.03, sz]))
  if (spill) {
    const [TL, TR, , BL] = L.corners, d3 = (p, q) => p.map((v, i) => v - q[i])
    sc.env = { top: [0, 0, 0], horizon: [0, 0, 0], bottom: [0, 0, 0] }
    sc.quads.length = 0
    sc.sphs.length = 0
    for (const m of sc.mats) if (m.type === M.EMISSIVE) m.emit = [0, 0, 0]
    sc.quads.push({ c: TL, a: d3(BL, TL), b: d3(TR, TL), e: [0.55, 0.52, 0.46], visible: false })
  }
}
// ---------- The page's room: everything round the table, as a panorama for site/ ----------
// The page draws the table top, the cloth and the jars itself; this is the rest of the room, seen from just
// above the jar: the table's legs (its top only casts its shadow: the camera looks through it), an oak
// floor and a rug, plaster walls, a tall window on the left that the sun comes in by, a window behind onto
// a garden with linen curtains, a sideboard with a vase of branches, books and a lamp, a picture, and an
// olive tree in the corner. The page projects it back onto this box, so it moves right as the camera does.
export const ROOM = { x0: -150, x1: 200, y0: -75, y1: 185, z0: -240, z1: 260, at: [0, 12, 0] }
function livingRoom(sc, { night = false } = {}) {
  const { x0, x1, y0, y1, z0, z1 } = ROOM
  const plaster = sc.tex(T.PLASTER, [...hex('#eee6da'), 0.03])
  const wallM = sc.mat({ type: M.DIFFUSE, albedo: [1, 1, 1], tex: plaster })
  const paint = sc.mat({ type: M.COATED, albedo: hex('#eeeae3'), rough: 0.35, coat: 0.4 })
  const slab = (a, b, m = wallM) => sc.add(box(a, b), m)
  // the back wall, with its window (x -125..-35, y -5..150)
  slab([x0 - 6, y0, z0 - 6], [-125, y1, z0]); slab([-35, y0, z0 - 6], [x1 + 6, y1, z0])
  slab([-125, y0, z0 - 6], [-35, -5, z0]); slab([-125, 150, z0 - 6], [-35, y1, z0])
  // the left wall, with a tall French window the sun comes in by (z 10..190, from the floor to y 150)
  slab([x0 - 6, y0, z0], [x0, y1, 10]); slab([x0 - 6, y0, 190], [x0, y1, z1]); slab([x0 - 6, 150, 10], [x0, y1, 190])
  // the right wall; the wall behind the camera, with a window of its own (x -80..80, y -15..150)
  slab([x1, y0, z0], [x1 + 6, y1, z1])
  slab([x0 - 6, y0, z1], [-80, y1, z1 + 6]); slab([80, y0, z1], [x1 + 6, y1, z1 + 6]); slab([-80, y0, z1], [80, -15, z1 + 6]); slab([-80, 150, z1], [80, y1, z1 + 6])
  slab([x0 - 6, y1, z0 - 6], [x1 + 6, y1 + 6, z1 + 6])
  // skirting boards
  slab([x0, y0, z0], [x1, y0 + 9, z0 + 1.5], paint); slab([x0, y0, z0], [x0 + 1.5, y0 + 9, z1], paint); slab([x1 - 1.5, y0, z0], [x1, y0 + 9, z1], paint)
  // window frames: a painted frame, a bar down the middle and one across, a deep sill
  const frame = (axis, plane, a0, a1, b0, b1) => {
    const put = (u0, u1, v0, v1, d0, d1) => axis === 'z' ? slab([u0, v0, plane + d0], [u1, v1, plane + d1], paint) : slab([plane + d0, v0, u0], [plane + d1, v1, u1], paint)
    const t = 6, bar = 3.2, dir = axis === 'z' ? -1 : -1
    put(a0, a1, b0, b0 + t, dir * 7, 0); put(a0, a1, b1 - t, b1, dir * 7, 0)
    put(a0, a0 + t, b0, b1, dir * 7, 0); put(a1 - t, a1, b0, b1, dir * 7, 0)
    const am = (a0 + a1) / 2, bm = b0 + (b1 - b0) * 0.62
    put(am - bar / 2, am + bar / 2, b0, b1, dir * 5, dir * 2); put(a0, a1, bm - bar / 2, bm + bar / 2, dir * 5, dir * 2)
    put(a0 - 4, a1 + 4, b0 - 3, b0, -6, 9)
  }
  frame('z', z0, -125, -35, -5, 150)
  frame('x', x0, 10, 190, y0, 150)
  slab([x0 - 5, y0, 69], [x0 - 2, 150, 72], paint); slab([x0 - 5, y0, 128], [x0 - 2, 150, 131], paint)
  // linen curtains either side of the back window, in soft folds
  const curtain = sc.mat({ type: M.DIFFUSE, albedo: hex('#e3dacb'), tex: sc.tex(T.LINEN, [...hex('#ffffff'), 3, ...hex('#f2ece2')]) })
  for (const [cx, w] of [[-147, 24], [-36, 22]]) for (let i = 0; i < 6; i++) {
    const fx = cx + (i / 6) * w, dz = 3 + 2.2 * Math.sin(i * 1.9)
    sc.add(box([fx, -40, z0 + dz], [fx + w / 6 + 0.6, 172, z0 + dz + 1.2]), curtain)
  }
  // floor: oak boards, and a woollen rug under the table
  const boards = sc.tex(T.WOOD, [...hex('#ad8763'), ...hex('#73533a'), 14, 3.5])
  sc.add(box([x0, y0 - 3, z0], [x1, y0, z1]), sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: boards, bump: boards, bumpScale: 0.003, rough: 0.45, coat: 0.3 }))
  const wool = sc.tex(T.LINEN, [...hex('#d3c8b4'), 2.2, ...hex('#c2b59d')])
  sc.add(box([-125, y0, -125], [135, y0 + 1, 135]), sc.mat({ type: M.DIFFUSE, albedo: [1, 1, 1], tex: wool, bump: wool, bumpScale: 0.004 }))
  // the table: an oak top (only its shadow) on four legs
  const oak = sc.tex(T.WOOD, [...hex('#b58a5a'), ...hex('#7a5532'), 0, 9])
  const oakM = sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: oak, rough: 0.45, coat: 0.3 })
  sc.add(box([-90, -3.5, -45], [90, 0, 55]), sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: oak, rough: 0.45, coat: 0.3, flags: F.NOCAM }))
  for (const [lx, lz] of [[-83, -38], [83, -38], [-83, 48], [83, 48]]) sc.add(box([lx - 3, y0, lz - 3], [lx + 3, -3.5, lz + 3]), oakM)
  slab([-80, -11, -41], [80, -3.5, -39], oakM); slab([-80, -11, 49], [80, -3.5, 51], oakM)
  // the sideboard against the back wall, and what stands on it
  const side = sc.tex(T.WOOD, [...hex('#9c7450'), ...hex('#664429'), 0, 7])
  const sideM = sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: side, rough: 0.4, coat: 0.35 })
  slab([18, 2, z0], [164, 5, z0 + 44], sideM); slab([21, -62, z0 + 1], [161, 2, z0 + 42], sideM)
  for (const lx of [24, 156]) for (const lz of [z0 + 4, z0 + 39]) slab([lx - 1.5, y0, lz - 1.5], [lx + 1.5, -62, lz + 1.5], sideM)
  for (const dx of [67, 114]) slab([dx - 0.3, -60, z0 + 42], [dx + 0.3, 0, z0 + 42.4], sc.mat({ type: M.DIFFUSE, albedo: [0.05, 0.04, 0.03] }))
  const stone = sc.tex(T.SPECKLE, [...hex('#e3dbcd'), ...hex('#5a4a3b'), 4, 0.45])
  sc.add(lathe([[0, 0], [7, 0], [9.5, 6], [10.5, 15], [8.5, 25], [5, 31], [4.6, 34], [0, 34]], 64, { smooth: 50 }), sc.mat({ type: M.COATED, albedo: [1, 1, 1], tex: stone, rough: 0.5, coat: 0.3 }), transform({ t: [138, 5, z0 + 22] }))
  const leafM = sc.mat({ type: M.DIFFUSE, albedo: hex('#7d8c6a') }), stemM = sc.mat({ type: M.DIFFUSE, albedo: hex('#5b4a38') })
  let seed = 11
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  for (let b = 0; b < 7; b++) {
    const lean = -0.5 + b * 0.17, twist = rnd() * 6.28, len = 45 + rnd() * 25
    const path = (t) => [138 + Math.sin(lean) * len * t + Math.cos(twist) * 4 * t * t, 5 + 30 + len * t * Math.cos(lean * 0.7), z0 + 22 + Math.sin(twist) * 6 * t]
    sc.add(tube(path, () => 0.35, 16, 5), stemM)
    for (let k = 0; k < 14; k++) { const p = path(0.25 + 0.75 * (k / 14)); sc.add(sphere(1.6 + rnd() * 0.8, 6), leafM, transform({ t: [p[0] + (rnd() - 0.5) * 4, p[1], p[2] + (rnd() - 0.5) * 4], s: [1, 0.35, 1] })) }
  }
  const books = [['#b0694a', 3.2, 27], ['#8a9479', 4, 24], ['#e2d8c6', 2.6, 25]]
  let by = 5
  for (const [c, h, w] of books) { slab([96, by, z0 + 10], [96 + w, by + h, z0 + 30], sc.mat({ type: M.COATED, albedo: hex(c), rough: 0.6, coat: 0.15 })); by += h }
  sc.add(lathe([[0, 0], [6, 0], [6.5, 2], [4, 9], [2, 20], [1.2, 30], [0, 30]], 48, { smooth: 50 }), sc.mat({ type: M.COATED, albedo: hex('#c9b8a0'), rough: 0.3, coat: 0.6 }), transform({ t: [36, 5, z0 + 22] }))
  const shade = night ? sc.mat({ type: M.EMISSIVE, emit: [7.5, 5.0, 2.6] }) : sc.mat({ type: M.DIFFUSE, albedo: hex('#efe6d6') })
  sc.add(lathe([[13, 0], [9, 20], [8.6, 20.3], [12.6, 0.3]], 48), shade, transform({ t: [36, 29, z0 + 22] }))
  if (night) sc.sphs.push({ c: [36, 36, z0 + 22], r: 3, e: [170, 112, 56] })
  // a picture over the sideboard: a soft landscape in ochre and sage
  const art = picture(256, 320, (u, v) => { const hill = 0.58 + 0.08 * Math.sin(u * 5 + 1) - 0.05 * Math.sin(u * 11); return v < hill ? [216 - 40 * v, 196 - 30 * v, 168 - 20 * v] : v < hill + 0.12 ? [150, 150, 112] : [178, 124, 82] })
  slab([62, 30, z0], [120, 102, z0 + 2.5], sideM)
  sc.add(box([66, 34, z0 + 2.5], [116, 98, z0 + 2.7]), sc.mat({ type: M.DIFFUSE, albedo: [1, 1, 1], tex: sc.tex(T.IMAGE, [], art) }))
  // an olive tree in a terracotta pot, in the corner by the back window
  sc.add(lathe([[0, 0], [15, 0], [19, 30], [21, 34], [21, 37], [0, 37]], 48, { smooth: 40 }), sc.mat({ type: M.DIFFUSE, albedo: hex('#b06e4c') }), transform({ t: [-120, y0, z0 + 32] }))
  sc.add(tube((t) => [-120 + 6 * Math.sin(t * 3), y0 + 37 + 95 * t, z0 + 32 + 4 * t], (t) => 2.4 - 1.4 * t, 16, 8), stemM)
  const olive = sc.mat({ type: M.DIFFUSE, albedo: hex('#8a9470') })
  for (let i = 0; i < 110; i++) {
    const a = rnd() * 6.28, r = 8 + rnd() * 34, h = y0 + 100 + rnd() * 70 - r * 0.4
    sc.add(sphere(2.2 + rnd() * 2.4, 6), olive, transform({ t: [-118 + Math.cos(a) * r, h, z0 + 38 + Math.sin(a) * r * 0.7], s: [1, 0.5, 1] }))
  }
  // outside: the sky, a lawn, and trees in the sun beyond the back window
  if (night) sc.env = { top: [0.022, 0.03, 0.065], horizon: [0.05, 0.05, 0.075], bottom: [0.008, 0.009, 0.011] }
  else sc.env = { top: [2.2, 2.45, 2.9], horizon: [3.1, 3.1, 3.05], bottom: [0.5, 0.62, 0.4] }
  const leaves = sc.mat({ type: M.DIFFUSE, albedo: hex('#6f8a4e') })
  for (let i = 0; i < 46; i++) sc.add(sphere(26 + rnd() * 30, 10), leaves, transform({ t: [-380 + rnd() * 520, y0 + 60 + rnd() * 220, z0 - 330 - rnd() * 260] }))
  sc.add(box([-900, y0 - 1, z0 - 900], [900, y0, z0 - 7]), sc.mat({ type: M.DIFFUSE, albedo: hex('#6f8550') }))
  // the sun: far off to the left and in front, so its light comes in straight (the page's own sun)
  if (!night) {
    const dir = [-0.62, 0.56, 0.55], l = Math.hypot(...dir), n = dir.map((v) => v / l), D = 3000, S = 60
    const c = n.map((v, i) => ROOM.at[i] + v * D)
    const side = (() => { const s = [n[2], 0, -n[0]], k = Math.hypot(...s); return s.map((v) => v / k) })()
    const up = [side[1] * n[2] - side[2] * n[1], side[2] * n[0] - side[0] * n[2], side[0] * n[1] - side[1] * n[0]]
    // a x b must face the room: side x up is -n
    const a = side.map((v) => v * S), b = up.map((v) => v * S)
    sc.quads.push({ c: c.map((v, i) => v - (a[i] + b[i]) / 2), a, b, e: [8250, 7300, 6100], visible: false })
  }
}
shots['room-day'] = (sc) => {
  livingRoom(sc)
  sc.cam = { ...sc.cam, pos: ROOM.at, target: [0, 12, -1], up: [0, 1, 0], aperture: 0, maxDepth: 8, exposure: 1 }
  sc.post = { ...sc.post, bloom: 0, vignette: 0, grain: 0, clampInd: 4, contrast: 1, lift: 0, wb: [1, 1, 1] }
}
shots['room-night'] = (sc) => {
  livingRoom(sc, { night: true })
  sc.cam = { ...sc.cam, pos: ROOM.at, target: [0, 12, -1], up: [0, 1, 0], aperture: 0, maxDepth: 8, exposure: 1 }
  sc.post = { ...sc.post, bloom: 0, vignette: 0, grain: 0, clampInd: 4, contrast: 1, lift: 0, wb: [1, 1, 1] }
}
// project points into the picture: pixel coordinates, for putting the website on the screen
function project(cam, pts) {
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], nm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l) }
  const f = nm(sub3(cam.target, cam.pos)), r = nm(crs(f, cam.up)), u = crs(r, f)
  const th = Math.tan((cam.fov * Math.PI) / 360), tw = (th * cam.w) / cam.h
  return pts.map((p) => { const d = sub3(p, cam.pos), zz = dot3(d, f); return [((dot3(d, r) / zz / tw + 1) / 2) * cam.w, ((1 - dot3(d, u) / zz / th) / 2) * cam.h] })
}
const screens = {}, pages = {}
shots['cafe-laptop'] = (sc, { spill = false } = {}) => {
  sc.env = { top: [0.16, 0.14, 0.12], horizon: [0.14, 0.12, 0.1], bottom: [0.05, 0.04, 0.03] }
  cafeRoom(sc, { window: 9 })
  cafeTable(sc)
  const corners = laptop(sc, { x: 0, z: 2, ry: 0.04 })
  latte(sc, { x: 12.5, z: 22.5, ry: -0.7 })
  waterGlass(sc, { x: 21, z: -12 })
  candle(sc, null, { x: -13, z: 22, ry: 0.35, id: 'orange', lit: true, waxTop: 6.8 })
  napkin(sc, { x: 15, z: 23, ry: -0.3 })
  const mid = corners.reduce((a, c) => a.map((v, i) => v + c[i] / 4), [0, 0, 0])
  const pos = [-9, 31, 66]
  sc.cam = { ...sc.cam, pos, target: [mid[0] + 0.6, mid[1] - 4.5, mid[2] + 2], up: [0, 1, 0], fov: 46, aperture: 1.6, focus: Math.hypot(...mid.map((v, i) => v - pos[i])), exposure: 1.55, maxDepth: 10 }
  sc.post = { ...sc.post, bloom: 0.28, threshold: 1.4, vignette: 0.32, grain: 0.012, wb: [1.0, 0.97, 0.92], clampInd: 3, contrast: 1.04, lift: 0.012 }
  screens['cafe-laptop'] = corners
  // 'spill': the room lit by nothing but the screen (a page the colour of the site's cream), as its own pass, so
  // the video can add it while the page is bright and fade it while it is dark
  if (spill) {
    const [TL, TR, , BL] = corners, d3 = (p, q) => p.map((v, i) => v - q[i])
    sc.env = { top: [0, 0, 0], horizon: [0, 0, 0], bottom: [0, 0, 0] }
    sc.quads.length = 0
    sc.sphs.length = 0
    for (const m of sc.mats) if (m.type === M.EMISSIVE) m.emit = [0, 0, 0]
    sc.quads.push({ c: TL, a: d3(BL, TL), b: d3(TR, TL), e: [0.55, 0.52, 0.46], visible: false })
  }
}
shots['table-phone'] = (sc) => {
  sc.env = { top: [0.17, 0.15, 0.13], horizon: [0.15, 0.13, 0.11], bottom: [0.05, 0.04, 0.03] }
  sc.quads.push({ c: [-120, 40, -80], a: [0, 110, 0], b: [0, 0, 160], e: [11, 11.2, 11.8], visible: false })
  cafeTable(sc)
  const corners = phone(sc, { x: 0, z: 0, ry: -0.1 })
  latte(sc, { x: 10.6, z: -11.5, ry: 0.9 })
  candle(sc, null, { x: -8.2, z: 9.6, ry: 0.3, id: 'orange', lit: true, waxTop: 6.8, label: true })
  napkin(sc, { x: -7.5, z: -9.5, ry: 0.5 })
  const bean = sc.mat({ type: M.COATED, albedo: hex('#3b2416'), rough: 0.4, coat: 0.5 })
  for (const [bx, bz, a] of [[6.2, 9.8, 0.4], [7.6, 11.4, 1.4], [5.4, 12.6, 2.2], [8.8, 8.9, 3.0]]) sc.add(sphere(0.55, 10), bean, transform({ t: [bx, 0.32, bz], ry: a, s: [1.0, 0.55, 0.7] }))
  const pos = [3, 50, 13]
  sc.cam = { ...sc.cam, pos, target: [0.2, 0, -0.4], up: [0, 0, -1], fov: 26, aperture: 0.45, focus: Math.hypot(pos[0] - 0, pos[1] - 0.8, pos[2] - 0), exposure: 1.2, maxDepth: 10 }
  sc.post = { ...sc.post, bloom: 0.22, threshold: 1.5, vignette: 0.3, grain: 0.012, wb: [1.0, 0.98, 0.94], clampInd: 6, contrast: 1.04, lift: 0.01 }
  screens['table-phone'] = corners
}

const [shot = 'hero', out = '/tmp/scene.bin', w, h, spp, ...flags] = process.argv.slice(2)
const sc = new Scene()
if (w) { sc.cam.w = +w; sc.cam.h = +h; sc.cam.spp = +spp }
shots[shot](sc, { lit: flags.includes('lit'), spill: flags.includes('spill'), frame: +(flags.find((f) => f.startsWith('frame='))?.slice(6) ?? 0) })
if (w) { sc.cam.w = +w; sc.cam.h = +h; sc.cam.spp = +spp }
// for the café shots: where the screen is in the picture, so the website can go on it
if (screens[shot]) writeFileSync(out.replace(/\.bin$/, '-screen.json'), JSON.stringify({ w: sc.cam.w, h: sc.cam.h, corners: project(sc.cam, screens[shot]), ...(pages[shot] ? { page: project(sc.cam, pages[shot]) } : {}) }))
sc.write(out)
console.log(shot, sc.tris.length, 'triangles', sc.mats.length, 'materials', `${sc.cam.w}x${sc.cam.h}`)
