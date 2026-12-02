// The Oakmoth scene: candle jars on a linen runner on an oak table, in a room with the sun coming in by the
// window (the room is a panorama traced from code: room-day.webp, room-night.webp), drawn with gl.js, and
// what the scroll does to them. The page says where in the story it is (0 the top, 1 to 4 the four scents, 5 the glass,
// 6 the pour, 7 the evening, 8 the set) and the camera, the light and the jars move to match.
import { Renderer, mat, lathe, arc, tube, box, sheet, card, linear, lerp, mix3, clamp, smooth, norm, sub, add, scale } from './gl.js'

const PI = Math.PI
export const SCENTS = [
  { id: 'fig', no: 'No. 01', name: 'Fig Leaf', notes: 'fig leaf, cedar, green tea', glass: [0.6, 0.7, 0.45], wax: '#ece4cf', paper: '#ece4d4', ink: '#2a241d' },
  { id: 'bonfire', no: 'No. 02', name: 'Bonfire Tea', notes: 'black tea, smoke, birch tar', glass: [0.5, 0.47, 0.45], wax: '#ebe5d9', paper: '#e9e2d6', ink: '#231f1c' },
  { id: 'orange', no: 'No. 03', name: 'Orange Blossom', notes: 'neroli, honey, warm amber', glass: [0.88, 0.5, 0.16], wax: '#f1e4c6', paper: '#efe5d2', ink: '#2b2219' },
  { id: 'linen', no: 'No. 04', name: 'Clean Linen', notes: 'cotton, white musk, iris', glass: [0.94, 0.96, 0.94], wax: '#f5f1e8', paper: '#eeeae2', ink: '#24221f' },
]

// ---------- The jar (centimetres): recycled glass, soy wax, a cotton wick, a paper label ----------
const R = 4.2, H = 8.8, WALL = 0.32, BASE = 0.8, RI = R - WALL, TOP = 7.5, RW = RI - 0.015
const GLASS = [[0, 0.05], [R - 0.55, 0], ...arc(R - 0.55, 0.55, 0.55, -PI / 2, 0, 10).slice(1), [R, H - 0.16], ...arc(R - 0.16, H - 0.16, 0.16, 0, PI, 10).slice(1), [RI, BASE + 0.35], ...arc(RI - 0.35, BASE + 0.35, 0.35, 0, -PI / 2, 8).slice(1), [0, BASE]]
const waxTop = (r) => TOP - 0.09 * (1 - (r / RW) ** 2)
const WAX = [[0, BASE + 0.01], [RW - 0.33, BASE + 0.01], ...arc(RW - 0.33, BASE + 0.34, 0.33, -PI / 2, 0, 8).slice(1), [RW, TOP], ...Array.from({ length: 16 }, (_, i) => { const r = RW * (1 - (i + 1) / 16); return [r, waxTop(r)] })]
const LABEL_W = 8, LABEL_HALF = LABEL_W / (2 * (R + 0.012))
// the wick, a little bent; the flame round its tip (FLAME_AT: the middle of its light)
const wick = (t) => [0.06 * Math.sin(t * 2.2), waxTop(0) - 0.05 + t * 0.82, 0.035 * t * t]
const FLAME_AT = [0.05, waxTop(0) + 1.25, 0.035]

// where the jars stand: M is the one the story follows (Orange Blossom); in the evening Fig Leaf and
// Bonfire Tea join it, and for the set the four stand together, Clean Linen too
const JARS = ['M', 'A', 'B', 'C']
const PLACES = [
  { M: [0, 0], A: [-62, -12], B: [64, -22], C: [76, 14] },
  { M: [0, 0], A: [-11.5, -7], B: [10.5, -13], C: [76, 14] },
  { M: [-4.9, 4.2], A: [-4.9, -6], B: [4.9, -6], C: [4.9, 4.2] },
]
const SCENT_OF = { A: 0, B: 1, C: 3 }

// ---------- The camera's path ----------
// t: what it looks at; az, el: round and up from the front; dist; fit: how wide the subject is (so a narrow
// screen steps back); sx, sy: where the subject sits on a wide screen, ty: how high on a tall one
const KEYS = [
  { t: [0, 4.6, 0], az: 0.32, el: 0.34, dist: 46, fit: 17, fitT: 19, sx: 0.36, sy: -0.02, ty: 0.36, scent: 2, spin: 0 },
  { t: [0, 4.9, 0], az: 0.06, el: 0.17, dist: 33, fit: 14, fitT: 16, sx: 0.36, sy: -0.04, ty: 0.4, scent: 0, spin: 2 * PI },
  { t: [0, 4.9, 0], az: -0.2, el: 0.21, dist: 32, fit: 14, fitT: 16, sx: 0.36, sy: -0.04, ty: 0.4, scent: 1, spin: 4 * PI },
  { t: [0, 4.9, 0], az: 0.12, el: 0.18, dist: 32, fit: 14, fitT: 16, sx: 0.36, sy: -0.04, ty: 0.4, scent: 2, spin: 6 * PI },
  { t: [0, 4.9, 0], az: -0.08, el: 0.23, dist: 33, fit: 14, fitT: 16, sx: 0.36, sy: -0.04, ty: 0.4, scent: 3, spin: 8 * PI },
  { t: [0, 4.9, 0], az: 0.78, el: 0.08, dist: 28, fit: 17, fitT: 19, sx: 0.32, sy: -0.02, ty: 0.5, scent: 2, spin: 10 * PI },
  { t: [0, 6.6, 0], az: 0.34, el: 0.7, dist: 44, fit: 24, fitT: 26, sx: 0.34, sy: -0.08, ty: 0.46, scent: 2, spin: 10 * PI },
  { t: [-0.5, 5.2, -5], az: 0.14, el: 0.34, dist: 70, fit: 44, fitT: 38, sx: 0.38, sy: -0.08, ty: 0.52, scent: 2, spin: 10 * PI + 0.3, dark: 1, group: 1 },
  { t: [0, 4.6, -1], az: 0.04, el: 0.42, dist: 62, fit: 30, fitT: 30, sx: 0.3, sy: -0.08, ty: 0.42, scent: 2, spin: 10 * PI + 0.1, dark: 0.4, group: 2 },
]
function key(story) {
  const i = clamp(Math.floor(story), 0, KEYS.length - 2)
  const a = KEYS[i], b = KEYS[i + 1], k = smooth(0, 1, story - i)
  const o = {}
  for (const n of ['az', 'el', 'dist', 'fit', 'fitT', 'sx', 'sy', 'ty', 'scent', 'spin', 'dark', 'group']) o[n] = lerp(a[n] ?? 0, b[n] ?? 0, k)
  o.t = mix3(a.t, b.t, k)
  // the jar changes scent on the way from one key to the next: straight from one to the other
  o.sA = a.scent
  o.sB = b.scent
  o.sf = k
  return o
}

// ---------- The other things on the table ----------
const LID = (() => { const r = R + 0.06; return [[0, 0], [r - 0.25, 0], ...arc(r - 0.25, 0.25, 0.25, -PI / 2, 0, 6).slice(1), [r, 0.85], ...arc(r - 0.25, 0.85, 0.25, 0, PI / 2, 6).slice(1), [0, 1.1]] })()
const DISH = [[0, 0.02], [1.9, 0], ...arc(1.9, 0.5, 0.5, -PI / 2, -0.2, 6).slice(1), [3.3, 0.95], ...arc(3.18, 0.95, 0.12, 0, PI, 6).slice(1), [2.2, 0.55], [0, 0.42]]
const JUG = [[0, 0], [5.4, 0], ...arc(5.4, 0.6, 0.6, -PI / 2, 0, 5).slice(1), [6.0, 14], [6.25, 14.6], [5.95, 14.7], [5.65, 14], [5.1, 0.7], [0, 0.6]]
const ball = (r, n = 10) => Array.from({ length: n + 1 }, (_, i) => { const a = -PI / 2 + (PI * i) / n; return [r * Math.cos(a), r * Math.sin(a)] })
// a little value noise, for the folds of the cloth
const h2 = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s) }
const vn = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
  const a = h2(xi, yi), b = h2(xi + 1, yi), c = h2(xi, yi + 1), d = h2(xi + 1, yi + 1)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}
const fbm2 = (x, y) => { let s = 0, a = 0.5; for (let i = 0; i < 4; i++) { s += a * vn(x, y); x *= 2.03; y *= 2.03; a *= 0.5 } return s }
// the room round the table, as the panorama was traced: its walls, floor and ceiling, and where from
const ROOM = { min: [-150, -75, -240], max: [200, 185, 260], at: [0, 12, 0] }
// the linen runner down the table: flat where the jars stand, in loose folds further along, with a hem
const RUNNER = 24
function folds(x, z) {
  let h = 0.12 * fbm2(x * 0.12, z * 0.2)
  h += 0.55 * Math.exp(-(((x - 34 - 0.3 * z) / 3) ** 2)) + 0.4 * Math.exp(-(((x + 41 + 0.2 * z) / 2.4) ** 2))
  h += 0.12 * (fbm2(x * 0.4 + 3, z * 0.3 + 7) - 0.5)
  const hem = 0.1 * smooth(RUNNER - 1.2, RUNNER - 0.4, Math.abs(z))
  return 0.04 + hem + Math.max(0, h) * smooth(17, 30, Math.hypot(x / 1.35, z))
}

// ---------- The labels, drawn with the page's fonts (1024 × 512, for 8 × 4 cm of paper) ----------
function labelArt(s) {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 512
  const x = c.getContext('2d')
  x.fillStyle = s.paper
  x.fillRect(0, 0, 1024, 512)
  for (let i = 0; i < 6000; i++) { x.fillStyle = `rgba(80, 60, 40, ${(Math.random() * 0.035).toFixed(3)})`; x.fillRect(Math.random() * 1024, Math.random() * 512, 1 + Math.random() * 2, 1) }
  const sans = '"Bricolage Grotesque Variable", system-ui, sans-serif', serif = '"Oakmoth Display", Georgia, serif'
  x.fillStyle = s.ink
  x.textAlign = 'center'
  const spaced = (text, font, y, gap) => { x.font = font; x.letterSpacing = `${gap}px`; x.fillText(text, 512 + gap / 2, y); x.letterSpacing = '0px' }
  spaced('OAKMOTH', `700 55px ${sans}`, 128, 19)
  x.fillRect(452, 158, 120, 3)
  spaced(s.no, `600 29px ${sans}`, 213, 7)
  x.font = `600 ${s.name.length > 13 ? 63 : 72}px ${serif}`
  x.fillText(s.name, 512, 300)
  x.font = `500 26px ${sans}`
  x.fillText(s.notes, 512, 350)
  spaced('HAND-POURED IN LONDON  ·  SOY WAX  ·  220 G', `600 19px ${sans}`, 444, 5)
  return c
}

// ---------- The scene ----------
export function oakmoth(canvas, { keep = false } = {}) {
  const gl = new Renderer(canvas, { keep })
  const m = {
    glass: gl.mesh(lathe(GLASS, 128)),
    wax: gl.mesh(lathe(WAX, 96)),
    label: gl.mesh(lathe([[R + 0.012, 2.3], [R + 0.012, 6.3]], 48, { a0: PI / 2 - LABEL_HALF, a1: PI / 2 + LABEL_HALF })),
    wick: gl.mesh(tube((t) => wick(t * 0.6), () => 0.06, 8, 8)),
    char: gl.mesh(tube((t) => wick(0.6 + t * 0.4), () => 0.064, 6, 8)),
    lid: gl.mesh(lathe(LID, 96)),
    dish: gl.mesh(lathe(DISH, 96)),
    match: gl.mesh(box(4.8, 0.22, 0.22)),
    head: gl.mesh(lathe(ball(0.2), 14)),
    runner: gl.mesh(sheet(240, 64, folds, [-120, 120, -RUNNER, RUNNER])),
    table: gl.mesh(box(240, 3.5, 100)),
    jug: gl.mesh(lathe(JUG, 96)),
    handle: gl.mesh(tube((t) => [5.9 + 3.4 * Math.sin(t * PI), 3 + 9.5 * t, 0], () => 0.6, 18, 10)),
    stream: gl.mesh(lathe([[0, 0], [0.2, 0], [0.17, 24], [0, 24]], 20)),
    card: gl.mesh(card()),
  }
  let labels = SCENTS.map((s) => gl.texture(labelArt(s)))
  // the room's two panoramas, by day and in the evening; a stand-in light until they've come
  const room = {}
  for (const k of ['day', 'night']) {
    const im = new Image()
    im.onload = () => { room[k] = gl.texture(im, { around: true }) }
    im.src = `/preview/oakmoth/room-${k}.webp`
  }
  const COL = Object.fromEntries(Object.entries({ oak: '#b48a60', cloth: '#d8ccb8', dish: '#e9e1d3', wood: '#b58a5a', match: '#d9c09a', head: '#7d2416', char: '#151210', cotton: '#d8d0c2', steel: '#9c9a96' }).map(([k, v]) => [k, linear(v)]))
  const WAX_COL = SCENTS.map((s) => linear(s.wax)), PAPER = SCENTS.map((s) => linear(s.paper))
  // A candle in a still room: the flame stands almost still and breathes slowly. Now and then a breath of
  // air reaches it: it leans, gets a little shorter and wavers for a second or two, and its light dips
  // with it. light: how bright, height: how tall, sway: how far the tip leans
  const calm = (t, seed) => {
    const n = (f, row) => vn(t * f + seed * 7.3, row + seed * 3.1) - 0.5
    const gust = smooth(0.7, 0.95, vn(t * 0.15 + seed * 5.1, 17.3 + seed))
    return {
      light: 0.92 * (1 + 0.03 * n(0.45, 2.2) - 0.07 * gust + 0.05 * gust * n(4.2, 8.8)),
      height: 1 + 0.035 * n(0.6, 1.3) - 0.12 * gust + 0.06 * gust * n(5.3, 4.4),
      sway: 0.1 * n(0.5, 5.7) + 0.55 * gust * n(1.7, 9.2),
    }
  }
  return {
    // the labels again, once the page's fonts have loaded
    relabel() { for (const t of labels) gl.gl.deleteTexture(t); labels = SCENTS.map((s) => gl.texture(labelArt(s))) },
    // the room has loaded (a video waits for it)
    ready: () => !!(room.day && room.night),
    frame(t, story, o) {
      const { width, height, dpr } = o
      gl.size(width, height, dpr)
      const k = key(story)
      // ---- the camera: a narrow screen steps back so the subject fits across it, and puts it higher
      const aspect = width / height
      const tall = smooth(1.15, 0.78, aspect)
      const fov = (lerp(30, 36, tall) * PI) / 180
      const hfov = 2 * Math.atan(Math.tan(fov / 2) * aspect)
      const sx = lerp(k.sx, 0, tall), sy = lerp(k.sy, k.ty, tall)
      const dist = Math.max(k.dist, lerp(k.fit, k.fitT, tall) / 2 / (Math.tan(hfov / 2) * lerp(1 - k.sx, 0.86, tall)))
      // it breathes a little, as if held
      const az = k.az + 0.025 * Math.sin(t * 0.21), el = k.el + 0.012 * Math.sin(t * 0.17 + 1)
      const eye = add(k.t, scale([Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)], dist))
      const view = mat.lookAt(eye, k.t)
      const proj = mat.perspective(fov, aspect, 1, 700)
      proj[8] -= sx
      proj[9] -= sy
      const vp = mat.mul(proj, view)
      // ---- the light: the sun through the window by day, only the flames at night
      const dark = clamp(k.dark), day = 1 - dark
      const sunDir = norm([-0.62, 0.56, 0.55])
      const intro = smooth(0, 1, o.intro ?? 1)
      const U = {
        uEye: eye, uView: view, uProj: proj, uTime: t, uViewport: [gl.w, gl.h], uPass: 1,
        uSunDir: sunDir, uSun: scale([3.3, 2.95, 2.5], day), uSky: mix3([0.3, 0.28, 0.26], [0.012, 0.01, 0.009], dark), uGround: mix3([0.17, 0.14, 0.11], [0.008, 0.006, 0.005], dark),
        uExposure: lerp(1.0, 2.3, dark) * lerp(0.06, 1, intro), uWin: [0.34, 0.45, 0.06, 0.02], uFlameC: [1.0, 0.5, 0.18], uLights: day * 0.8 + 0.2, uFilter: [1, 1, 1],
        uRoomDay: room.day, uRoomNight: room.night, uRoomOn: room.day && room.night ? 1 : 0, uDark: dark, uAmb: 0.85,
        uRoomMin: ROOM.min, uRoomMax: ROOM.max, uRoomAt: ROOM.at, uNearFar: [1, 700],
      }
      // ---- the lens: focused on the jar, about f/3; the room behind is soft, nearer and further things too
      // (on the front of the jar, where its label is)
      const focus = dist - 3.4, aperture = 0.55
      const blurAt = (d) => aperture * Math.abs(1 / focus - 1 / d)
      const lens = [focus, (aperture * gl.h) / fov, clamp(gl.h / 90, 4, 16)]
      const bgBlur = blurAt(260) * 0.8
      // ---- the jars: where they stand, which way they face, which scent, lit or not
      const g = clamp(k.group, 0, 2)
      const place = (n) => {
        const [p, q, f] = g < 1 ? [PLACES[0][n], PLACES[1][n], smooth(0, 1, g)] : [PLACES[1][n], PLACES[2][n], smooth(0, 1, g - 1)]
        return [lerp(p[0], q[0], f), lerp(p[1], q[1], f)]
      }
      // the pour: the jar empties while the camera rises, then fills from the jug
      const level = clamp(1 - smooth(5.0, 5.45, story) + smooth(5.7, 6.45, story), 0.02, 1)
      const jugIn = smooth(5.2, 5.65, story) * (1 - smooth(6.45, 6.9, story))
      const mLit = (o.lit ?? 1) * (1 - smooth(4.9, 5.15, story) * (1 - smooth(6.55, 6.85, story)))
      const othersLit = smooth(6.6, 7.0, story)
      const sf = smooth(0.25, 0.75, k.sf)
      const jars = JARS.map((n, i) => {
        const [x, z] = place(n)
        const isM = n === 'M'
        const s = isM ? null : SCENT_OF[n]
        const L = isM ? level : 1
        // labels face the camera (each jar sees it from its own angle), the others turned a little
        const face = Math.atan2(eye[0] - x, eye[2] - z)
        const ry = isM ? face + k.spin + (o.spin ?? 0) : face + [0, 0.3, -0.35, -0.2][i]
        const lit = isM ? mLit : othersLit
        const y = BASE + (TOP - BASE) * L - TOP
        const f = mat.model([x, 0, z], [0, ry, 0])
        const flame = mat.apply(f, [FLAME_AT[0], FLAME_AT[1] + y, FLAME_AT[2]])
        const air = calm(t, i * 1.7)
        return {
          n, x, z, ry, L, lit: lit * air.light, air, flame, model: f,
          glass: isM ? mix3(SCENTS[k.sA].glass, SCENTS[k.sB].glass, sf) : SCENTS[s].glass,
          wax: isM ? mix3(WAX_COL[k.sA], WAX_COL[k.sB], sf) : WAX_COL[s],
          label: isM ? (k.sf < 0.5 ? k.sA : k.sB) : s,
          waxModel: mat.model([x, BASE * (1 - L), z], [0, ry, 0], [1, L, 1]),
          wickModel: mat.model([x, y, z], [0, ry, 0]),
          on: Math.abs(x) < 58 && Math.abs(z) < 42,
          d: Math.hypot(x - eye[0], z - eye[2]),
        }
      })
      const shown = jars.filter((j) => j.on).sort((a, b) => b.d - a.d)
      U.uFlame = new Float32Array(16)
      U.uFlameTint = new Float32Array(12)
      jars.forEach((j, i) => {
        U.uFlame.set([...j.flame, j.on ? j.lit * 5.5 : 0], i * 4)
        U.uFlameTint.set(j.glass.map((c) => Math.pow(c, 0.7)), i * 3)
      })
      // where the window's light, gathered by each jar, lands on the cloth
      const away = norm([-sunDir[0], 0, -sunDir[2]])
      U.uCaustic = new Float32Array(16)
      U.uCausticTint = new Float32Array(12)
      jars.forEach((j, i) => {
        U.uCaustic.set([j.x + away[0] * (R + 3.2), j.z + away[2] * (R + 3.2), 2.8, j.on ? 0.3 * day : 0], i * 4)
        U.uCausticTint.set(j.glass.map((c) => c * c), i * 3)
      })
      U.uJar = new Float32Array(16)
      jars.forEach((j, i) => U.uJar.set([j.x, j.z, R, j.on ? 1 : 0], i * 4))
      // the jug comes down from above on the right, tipped towards the jar, pouring from its lip
      const jug = mat.model([9.6, H + 4 + (1 - jugIn) * 30, -0.5], [0, 0, 0.8], 0.7)
      const spout = mat.apply(jug, [-6.1, 14.6, 0])
      const surface = BASE + (TOP - BASE) * level
      // ---- 1: the window's shadow map
      const center = [0, 2, -6]
      const lightView = mat.lookAt(add(center, scale(sunDir, 150)), center)
      const lightProj = mat.ortho(-50, 50, -50, 50, 20, 320)
      U.uShadowVP = mat.mul(lightProj, lightView)
      gl.shadowPass()
      const cast = (mesh, model) => gl.draw(mesh, 'depth', { uModel: model, uView: lightView, uProj: lightProj }, {})
      for (const j of shown) cast(m.wax, j.waxModel)
      cast(m.lid, mat.model([14.5, 0.06, -2], [0, 0.4, 0]))
      cast(m.dish, mat.model([-11, 0.06, 11]))
      if (jugIn > 0.01) { cast(m.jug, jug); cast(m.handle, jug) }
      // ---- 2: the room, without the glass
      gl.roomPass()
      U.uShadow = gl.shadowTex
      gl.draw(gl.full, 'bg', { ...U, uProjK: [proj[0], proj[5], -proj[8], -proj[9]], uBlur: bgBlur, uBlurLod: Math.log2(Math.max(1, (bgBlur / ((2 * PI) / 1536)) * 0.6)) }, { depthTest: false, depthWrite: false })
      const draw = (mesh, u) => gl.draw(mesh, 'surface', { uRough: 0.7, uSpec: 0.3, uKind: 0, uGlow: 0, uGlowAt: [0, -100, 0], uClipTop: 1e5, uClipBottom: -1e5, ...U, ...u })
      draw(m.table, { uModel: mat.model([0, -1.75, 5]), uColor: COL.oak, uKind: 8, uRough: 0.42, uSpec: 0.45 })
      draw(m.runner, { uModel: mat.model(), uColor: COL.cloth, uKind: 1, uRough: 0.9, uSpec: 0.18 })
      draw(m.lid, { uModel: mat.model([14.5, 0.06, -2], [0, 0.4, 0]), uColor: COL.wood, uKind: 2, uRough: 0.45, uSpec: 0.35 })
      draw(m.dish, { uModel: mat.model([-11, 0.06, 11]), uColor: COL.dish, uKind: 7, uRough: 0.2, uSpec: 0.8 })
      ;[[0.35, 0], [-0.25, 0.5]].forEach(([a, dz], i) => {
        const mm = mat.model([-11.4 + i * 0.6, 0.62 + i * 0.22, 10.9 + dz], [0, a, 0])
        draw(m.match, { uModel: mm, uColor: COL.match, uRough: 0.8, uSpec: 0.1 })
        draw(m.head, { uModel: mat.model(mat.apply(mm, [2.55, 0, 0]), [0, 0, 0], [1.3, 0.85, 0.85]), uColor: COL.head, uRough: 0.6, uSpec: 0.3 })
      })
      for (const j of shown) {
        draw(m.wax, { uModel: j.waxModel, uColor: j.wax, uKind: 4, uRough: j.lit > 0.3 ? 0.12 : 0.5, uSpec: 0.4, uGlow: j.lit, uGlowAt: j.flame, uFilter: j.glass })
        draw(m.label, { uModel: j.model, uMap: labels[j.label], uColor: PAPER[j.label], uKind: 5, uRough: 0.85, uSpec: 0.15, uGlow: j.lit, uFilter: j.glass })
        const burnt = j.n !== 'M' || story < 5.4 || story > 6.6
        draw(m.wick, { uModel: j.wickModel, uColor: burnt ? COL.char : COL.cotton, uRough: 0.9, uSpec: 0.05 })
        draw(m.char, { uModel: j.wickModel, uColor: COL.char, uRough: 0.9, uSpec: 0.05 })
      }
      if (jugIn > 0.01) {
        draw(m.jug, { uModel: jug, uColor: COL.steel, uKind: 6, uRough: 0.22 })
        draw(m.handle, { uModel: jug, uColor: COL.steel, uKind: 6, uRough: 0.3 })
      }
      const head = smooth(5.62, 5.72, story), tail = smooth(6.38, 6.46, story)
      if (head > 0 && tail < 1) {
        // the stream falls from the spout to the wax: its head comes down first, and at the end its tail
        const top = spout[1] - surface
        draw(m.stream, { uModel: mat.model([spout[0], surface, spout[2]]), uColor: WAX_COL[2], uKind: 4, uRough: 0.25, uSpec: 0.5, uWobble: 1, uClipBottom: top * (1 - head), uClipTop: top * (1 - tail) })
      }
      for (const j of shown) if (j.lit > 0.01) gl.draw(m.card, 'flame', { ...U, uCenter: [j.flame[0], j.flame[1] - 1.0, j.flame[2]], uSize: [0.5, 2.6], uCentered: 0, uSway: j.air.sway, uFlick: j.air.height, uAmt: clamp(j.lit) }, { blend: 'add', depthWrite: false })
      // ---- 3: the room as a picture, the glass looking through it, the flames' glow
      gl.finalPass(lens)
      const F = { ...U, uPass: 0, uScene: gl.viewTex }
      gl.draw(gl.full, 'blit', F, { depthTest: false, depthWrite: false })
      const seen = 8.4 / (2 * dist * Math.tan(hfov / 2))
      for (const j of shown) gl.draw(m.glass, 'glass', { ...F, uModel: j.model, uTint: j.glass, uThick: 1.25, uBend: 0.2 * seen }, { cull: 'back' })
      for (const j of shown) {
        const a = clamp(j.lit) * (1 + 2.2 * (j.n === 'M' ? o.flare ?? 0 : 0))
        if (a > 0.01) gl.draw(m.card, 'glow', { ...F, uCenter: j.flame, uSize: [6 * (1 + (o.flare ?? 0)), 6 * (1 + (o.flare ?? 0))], uCentered: 1, uAmt: a, uGlowC: mix3([0.34, 0.2, 0.08], [0.6, 0.34, 0.13], dark) }, { blend: 'add', depthTest: false })
      }
      gl.present()
      // ---- for the page: where the main jar and its flame are on the screen, in CSS pixels
      const M = jars[0]
      const toPx = (p) => { const q = mat.apply(vp, p); return [(q[0] * 0.5 + 0.5) * width, (0.5 - q[1] * 0.5) * height] }
      const pts = []
      for (const dx of [-R, R]) for (const dz of [-R, R]) for (const y of [0, H]) pts.push(toPx([M.x + dx, y, M.z + dz]))
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
      return { jar: { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }, flame: toPx(M.flame), lit: mLit }
    },
  }
}
