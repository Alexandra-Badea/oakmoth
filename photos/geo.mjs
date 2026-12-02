// Geometry and the scene file for pt.c. Units: centimetres, y up.
import { readFileSync, writeFileSync } from 'node:fs'

export const T = { IMAGE: 0, LINEN: 1, WOOD: 2, PLASTER: 3, FLAME: 4, SPECKLE: 5, PAPER: 6, WAX: 7, MARBLE: 8, PLANAR: 9 }
export const M = { DIFFUSE: 0, COATED: 1, METAL: 2, GLASS: 3, EMISSIVE: 4, PASS: 5 }
export const F = { NOSHADOW: 1, GLOW: 4, THIN: 8, NOCAM: 16 }
const srgb = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
export const hex = (h) => [1, 3, 5].map((i) => srgb(parseInt(h.slice(i, i + 2), 16) / 255))

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const nrm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l] }

export class Scene {
  constructor() {
    this.tris = []
    this.mats = []
    this.texs = []
    this.quads = []
    this.sphs = []
    this.cam = { pos: [0, 10, 40], target: [0, 4, 0], up: [0, 1, 0], fov: 30, aperture: 0, focus: 40, w: 800, h: 1000, spp: 64, maxDepth: 10, exposure: 1 }
    this.post = { bloom: 0, threshold: 1.5, vignette: 0.25, grain: 0.012, wb: [1, 1, 1], clampInd: 8, contrast: 1, lift: 0 }
    this.env = { top: [0.5, 0.5, 0.5], horizon: [0.5, 0.5, 0.5], bottom: [0.2, 0.2, 0.2] }
  }
  tex(kind, p = [], img = null) {
    const params = new Array(12).fill(0)
    p.forEach((v, i) => (params[i] = v))
    this.texs.push({ kind, params, img })
    return this.texs.length - 1
  }
  mat(o) {
    this.mats.push({ type: M.DIFFUSE, albedo: [0.8, 0.8, 0.8], rough: 0.5, ior: 1.5, absorb: [0, 0, 0], emit: [0, 0, 0], tex: -1, bump: -1, bumpScale: 0, coat: 0, trans: 0, flags: 0, shadowTint: [1, 1, 1], p: [], ...o })
    return this.mats.length - 1
  }
  // a triangle with per-vertex normals and uvs; xf: optional transform of points and normals
  tri(p, n, uv, mat) { this.tris.push({ p, n, uv, mat }) }
  add(mesh, mat, xf = null) {
    for (const t of mesh) {
      let p = t.p, n = t.n
      if (xf) { p = p.map(xf.point); n = n.map(xf.normal) }
      this.tri(p, n, t.uv, mat)
    }
  }
  write(path) {
    const parts = []
    const f = (...v) => { const b = Buffer.alloc(4 * v.length); v.forEach((x, i) => b.writeFloatLE(x, 4 * i)); parts.push(b) }
    const i = (...v) => { const b = Buffer.alloc(4 * v.length); v.forEach((x, k) => b.writeInt32LE(x | 0, 4 * k)); parts.push(b) }
    parts.push(Buffer.from('PTS1'))
    const c = this.cam
    f(...c.pos, ...c.target, ...c.up, c.fov, c.aperture, c.focus)
    i(c.w, c.h, c.spp, c.maxDepth)
    f(c.exposure)
    const q = this.post
    f(q.bloom, q.threshold, q.vignette, q.grain, ...q.wb, q.clampInd, q.contrast, q.lift)
    f(...this.env.top, ...this.env.horizon, ...this.env.bottom)
    i(this.texs.length)
    for (const t of this.texs) {
      const img = t.img
      i(t.kind, img ? img.w : 0, img ? img.h : 0)
      f(...t.params)
      if (img && (t.kind === T.IMAGE || t.kind === T.PAPER || t.kind === T.PLANAR)) parts.push(img.data)
    }
    i(this.mats.length)
    for (const m of this.mats) {
      i(m.type); f(...m.albedo, m.rough, m.ior, ...m.absorb, ...m.emit); i(m.tex, m.bump); f(m.bumpScale, m.coat, m.trans); i(m.flags); f(...m.shadowTint)
      const p = new Array(8).fill(0); (m.p || []).forEach((v, k) => (p[k] = v)); f(...p)
    }
    i(this.tris.length)
    for (const t of this.tris) { f(...t.p[0], ...t.p[1], ...t.p[2], ...t.n[0], ...t.n[1], ...t.n[2], ...t.uv[0], ...t.uv[1], ...t.uv[2]); i(t.mat) }
    i(this.quads.length)
    for (const qd of this.quads) { f(...qd.c, ...qd.a, ...qd.b, ...qd.e); i(qd.visible ? 1 : 0); i(qd.gobo ? 1 : 0); if (qd.gobo) f(...qd.gobo.c, ...qd.gobo.u, ...qd.gobo.v, qd.gobo.bar) }
    i(this.sphs.length)
    for (const s of this.sphs) f(...s.c, s.r, ...s.e)
    writeFileSync(path, Buffer.concat(parts))
  }
}

// ---------- Transforms ----------
export function transform({ t = [0, 0, 0], ry = 0, rx = 0, rz = 0, s = 1 } = {}) {
  const rot = (v) => {
    let [x, y, z] = v
    if (rx) { const c = Math.cos(rx), sn = Math.sin(rx); [y, z] = [y * c - z * sn, y * sn + z * c] }
    if (rz) { const c = Math.cos(rz), sn = Math.sin(rz); [x, y] = [x * c - y * sn, x * sn + y * c] }
    if (ry) { const c = Math.cos(ry), sn = Math.sin(ry); [x, z] = [x * c + z * sn, -x * sn + z * c] }
    return [x, y, z]
  }
  const sc = Array.isArray(s) ? s : [s, s, s]
  return {
    point: (p) => { const r = rot([p[0] * sc[0], p[1] * sc[1], p[2] * sc[2]]); return [r[0] + t[0], r[1] + t[1], r[2] + t[2]] },
    normal: (n) => nrm(rot([n[0] / sc[0], n[1] / sc[1], n[2] / sc[2]])),
  }
}

// ---------- Shapes ----------
// A surface turned on a lathe from a profile of [r, y] points. The normal is the profile's direction
// turned right, so walk outer surfaces upwards and inner ones downwards. smooth: max angle (degrees)
// between segments that still share a normal; uv: u round, v along the profile (by length)
export function lathe(profile, segs = 96, { smooth = 35, a0 = 0, a1 = Math.PI * 2 } = {}) {
  const n = profile.length
  const segN = []
  for (let k = 0; k < n - 1; k++) {
    const [r0, y0] = profile[k], [r1, y1] = profile[k + 1]
    const dr = r1 - r0, dy = y1 - y0, l = Math.hypot(dr, dy) || 1
    segN.push([dy / l, -dr / l])
  }
  let acc = [0]
  for (let k = 1; k < n; k++) acc.push(acc[k - 1] + Math.hypot(profile[k][0] - profile[k - 1][0], profile[k][1] - profile[k - 1][1]))
  const total = acc[n - 1] || 1
  const cosLim = Math.cos((smooth * Math.PI) / 180)
  // normal at the start (side 0) and end (side 1) of each segment
  const nAt = (k, side) => {
    const own = segN[k]
    const other = side === 0 ? segN[k - 1] : segN[k + 1]
    if (!other) return own
    const d = own[0] * other[0] + own[1] * other[1]
    if (d < cosLim) return own
    const m = [own[0] + other[0], own[1] + other[1]], l = Math.hypot(...m) || 1
    return [m[0] / l, m[1] / l]
  }
  const out = []
  const full = Math.abs(a1 - a0 - Math.PI * 2) < 1e-6
  for (let s = 0; s < segs; s++) {
    const t0 = a0 + ((a1 - a0) * s) / segs, t1 = a0 + ((a1 - a0) * (s + 1)) / segs
    const c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1)
    const u0 = s / segs, u1 = (s + 1) / segs
    for (let k = 0; k < n - 1; k++) {
      const [ra, ya] = profile[k], [rb, yb] = profile[k + 1]
      if (ra < 1e-9 && rb < 1e-9) continue
      const na = nAt(k, 0), nb = nAt(k, 1)
      const P = (r, y, c, sn) => [r * sn, y, r * c]
      const N = (nn, c, sn) => [nn[0] * sn, nn[1], nn[0] * c]
      const va = acc[k] / total, vb = acc[k + 1] / total
      const A = P(ra, ya, c0, s0), B = P(rb, yb, c0, s0), C = P(rb, yb, c1, s1), D = P(ra, ya, c1, s1)
      const nA = N(na, c0, s0), nB = N(nb, c0, s0), nC = N(nb, c1, s1), nD = N(na, c1, s1)
      // winding so that the geometric normal agrees with the profile normal
      if (rb > 1e-9) out.push({ p: [A, C, B], n: [nA, nC, nB], uv: [[u0, va], [u1, vb], [u0, vb]] })
      if (ra > 1e-9) out.push({ p: [A, D, C], n: [nA, nD, nC], uv: [[u0, va], [u1, va], [u1, vb]] })
    }
  }
  void full
  return fixWinding(out)
}
// makes each triangle's winding match its vertex normals (the tracer flips the geometric normal to
// agree with the shading one anyway, but glass needs to know which side is inside)
function fixWinding(tris) {
  for (const t of tris) {
    const g = cross(sub(t.p[1], t.p[0]), sub(t.p[2], t.p[0]))
    const s = [t.n[0][0] + t.n[1][0] + t.n[2][0], t.n[0][1] + t.n[1][1] + t.n[2][1], t.n[0][2] + t.n[1][2] + t.n[2][2]]
    if (g[0] * s[0] + g[1] * s[1] + g[2] * s[2] < 0) { t.p = [t.p[0], t.p[2], t.p[1]]; t.n = [t.n[0], t.n[2], t.n[1]]; t.uv = [t.uv[0], t.uv[2], t.uv[1]] }
  }
  return tris
}
// a round corner from angle a to b (radians) about [cr, cy], as profile points
export function arc(cr, cy, rad, a, b, steps = 8) {
  const pts = []
  for (let i = 0; i <= steps; i++) { const t = a + ((b - a) * i) / steps; pts.push([cr + rad * Math.cos(t), cy + rad * Math.sin(t)]) }
  return pts
}
// a box from min to max, flat normals, uv by size in cm
export function box(mn, mx) {
  const [x0, y0, z0] = mn, [x1, y1, z1] = mx
  const faces = [
    [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0]],
    [[x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], [-1, 0, 0]],
    [[x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [0, 1, 0]],
    [[x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [0, -1, 0]],
    [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]],
    [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]],
  ]
  const out = []
  for (const [a, b, c, d, n] of faces) {
    const uv = (p) => (n[0] ? [p[2], p[1]] : n[1] ? [p[0], p[2]] : [p[0], p[1]])
    out.push({ p: [a, b, c], n: [n, n, n], uv: [uv(a), uv(b), uv(c)] }, { p: [a, c, d], n: [n, n, n], uv: [uv(a), uv(c), uv(d)] })
  }
  return fixWinding(out)
}
// a rounded box: a box with its edges rounded (by insetting a lathe? no: by a superellipse grid)
export function roundedBox(size, radius, segs = 6) {
  // built as a grid sphere pushed out to a box with rounded edges
  const [sx, sy, sz] = size.map((v) => v / 2)
  const N = segs * 4
  const pts = []
  const pt = (u, v) => {
    const th = u * Math.PI * 2, ph = v * Math.PI
    const d = [Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)]
    // the point on the rounded box in that direction
    const core = [sx - radius, sy - radius, sz - radius]
    let lo = 0, hi = Math.max(sx, sy, sz) * 2
    for (let it = 0; it < 30; it++) {
      const m = (lo + hi) / 2, q = d.map((c) => c * m)
      const e = q.map((c, k) => Math.max(Math.abs(c) - core[k], 0))
      const dist = Math.hypot(...e) - radius
      if (dist > 0) hi = m; else lo = m
    }
    const q = d.map((c) => c * lo)
    const e = q.map((c, k) => Math.sign(c) * Math.max(Math.abs(c) - core[k], 0))
    return { p: q, n: nrm(e.some((c) => c !== 0) ? e : d) }
  }
  for (let j = 0; j <= N; j++) { const row = []; for (let i = 0; i <= N; i++) row.push(pt(i / N, j / N)); pts.push(row) }
  const out = []
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const a = pts[j][i], b = pts[j][i + 1], c = pts[j + 1][i + 1], d = pts[j + 1][i]
    const uv = (x) => [x.p[0], x.p[2]]
    out.push({ p: [a.p, b.p, c.p], n: [a.n, b.n, c.n], uv: [uv(a), uv(b), uv(c)] }, { p: [a.p, c.p, d.p], n: [a.n, c.n, d.n], uv: [uv(a), uv(c), uv(d)] })
  }
  return fixWinding(out)
}
// a sheet over the xz plane, its height given by fn(x, z); normals from the height field
export function sheet(x0, x1, z0, z1, nx, nz, fn) {
  const P = (x, z) => [x, fn(x, z), z]
  const e = 0.02
  const N = (x, z) => nrm([-(fn(x + e, z) - fn(x - e, z)) / (2 * e), 1, -(fn(x, z + e) - fn(x, z - e)) / (2 * e)])
  const out = []
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const xa = x0 + ((x1 - x0) * i) / nx, xb = x0 + ((x1 - x0) * (i + 1)) / nx
    const za = z0 + ((z1 - z0) * j) / nz, zb = z0 + ((z1 - z0) * (j + 1)) / nz
    const A = P(xa, za), B = P(xb, za), C = P(xb, zb), D = P(xa, zb)
    out.push({ p: [A, C, B], n: [N(xa, za), N(xb, zb), N(xb, za)], uv: [[xa, za], [xb, zb], [xb, za]] })
    out.push({ p: [A, D, C], n: [N(xa, za), N(xa, zb), N(xb, zb)], uv: [[xa, za], [xa, zb], [xb, zb]] })
  }
  return fixWinding(out)
}
// a tube along a curve c(t) for t in 0..1, radius r(t)
export function tube(c, r, steps = 24, around = 12) {
  const out = []
  const ring = (t) => {
    const p = c(t), q = c(Math.min(1, t + 1e-3)), q0 = c(Math.max(0, t - 1e-3))
    const tg = nrm(sub(q, q0))
    let side = Math.abs(tg[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]
    const b = nrm(cross(tg, side)), n2 = cross(b, tg)
    const rr = r(t)
    return Array.from({ length: around + 1 }, (_, k) => {
      const a = (k / around) * Math.PI * 2
      const d = [b[0] * Math.cos(a) + n2[0] * Math.sin(a), b[1] * Math.cos(a) + n2[1] * Math.sin(a), b[2] * Math.cos(a) + n2[2] * Math.sin(a)]
      return { p: [p[0] + d[0] * rr, p[1] + d[1] * rr, p[2] + d[2] * rr], n: d, uv: [k / around, t] }
    })
  }
  let prev = ring(0)
  for (let s = 1; s <= steps; s++) {
    const cur = ring(s / steps)
    for (let k = 0; k < around; k++) {
      const a = prev[k], b = prev[k + 1], cc = cur[k + 1], d = cur[k]
      out.push({ p: [a.p, b.p, cc.p], n: [a.n, b.n, cc.n], uv: [a.uv, b.uv, cc.uv] }, { p: [a.p, cc.p, d.p], n: [a.n, cc.n, d.n], uv: [a.uv, cc.uv, d.uv] })
    }
    prev = cur
  }
  return fixWinding(out)
}
export function sphere(r, segs = 24) {
  const prof = []
  for (let i = 0; i <= segs; i++) { const a = -Math.PI / 2 + (Math.PI * i) / segs; prof.push([r * Math.cos(a), r * Math.sin(a)]) }
  return lathe(prof, segs * 2, { smooth: 90 })
}
export function loadImage(path) {
  const b = readFileSync(path)
  const w = b.readUInt32LE(0), h = b.readUInt32LE(4)
  return { w, h, data: b.subarray(8) }
}

// a profile of [z, y] points swept along x (a photographer's paper sweep, a folded napkin's edge...)
export function extrude(profile, x0, x1, nx = 1) {
  const out = []
  const nrm2 = (k) => {
    const a = profile[Math.max(0, k - 1)], b = profile[Math.min(profile.length - 1, k + 1)]
    const dz = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dz, dy) || 1
    return [0, dz / l, -dy / l]
  }
  for (let k = 0; k < profile.length - 1; k++) for (let i = 0; i < nx; i++) {
    const xa = x0 + ((x1 - x0) * i) / nx, xb = x0 + ((x1 - x0) * (i + 1)) / nx
    const [za, ya] = profile[k], [zb, yb] = profile[k + 1]
    const A = [xa, ya, za], B = [xb, ya, za], C = [xb, yb, zb], D = [xa, yb, zb]
    const na = nrm2(k), nb = nrm2(k + 1)
    out.push({ p: [A, B, C], n: [na, na, nb], uv: [[xa, za], [xb, za], [xb, zb]] }, { p: [A, C, D], n: [na, nb, nb], uv: [[xa, za], [xb, zb], [xa, zb]] })
  }
  return fixWindingExport(out)
}
export function fixWindingExport(t) { return t.map((x) => x) }

// A slab with rounded corners seen from above (radius rc) and rounded edges (radius re): a laptop's base,
// its lid, a phone. w along x, d along z, from y = 0 to h.
export function roundSlab(w, d, h, rc, re, nc = 10, ne = 5) {
  const out = []
  const line = []
  const cs = [[w / 2 - rc, d / 2 - rc, 0], [-(w / 2 - rc), d / 2 - rc, Math.PI / 2], [-(w / 2 - rc), -(d / 2 - rc), Math.PI], [w / 2 - rc, -(d / 2 - rc), (3 * Math.PI) / 2]]
  for (const [cx, cz, a0] of cs) for (let i = 0; i <= nc; i++) { const a = a0 + (i / nc) * (Math.PI / 2); line.push([cx + rc * Math.cos(a), cz + rc * Math.sin(a), Math.cos(a), Math.sin(a)]) }
  line.push(line[0])
  // across an edge, from the bottom face round the side to the top face: [how far in, height, normal out, normal up]
  const prof = []
  for (let i = 0; i <= ne; i++) { const a = -Math.PI / 2 + (i / ne) * (Math.PI / 2); prof.push([-re + re * Math.cos(a), re + re * Math.sin(a), Math.cos(a), Math.sin(a)]) }
  for (let i = 0; i <= ne; i++) { const a = (i / ne) * (Math.PI / 2); prof.push([-re + re * Math.cos(a), h - re + re * Math.sin(a), Math.cos(a), Math.sin(a)]) }
  const P = (l, q) => [l[0] + l[2] * q[0], q[1], l[1] + l[3] * q[0]]
  const N = (l, q) => [l[2] * q[2], q[3], l[3] * q[2]]
  for (let i = 0; i < line.length - 1; i++) for (let j = 0; j < prof.length - 1; j++) {
    const a = line[i], b = line[i + 1], p = prof[j], q = prof[j + 1]
    const A = P(a, p), B = P(b, p), C = P(b, q), D = P(a, q)
    const u0 = i / (line.length - 1), u1 = (i + 1) / (line.length - 1)
    out.push({ p: [A, B, C], n: [N(a, p), N(b, p), N(b, q)], uv: [[u0, j], [u1, j], [u1, j + 1]] }, { p: [A, C, D], n: [N(a, p), N(b, q), N(a, q)], uv: [[u0, j], [u1, j + 1], [u0, j + 1]] })
  }
  // the top and bottom faces, as fans from the middle
  for (const [y, ny, k] of [[h, 1, prof.length - 1], [0, -1, 0]]) {
    const c = [0, y, 0], n = [0, ny, 0]
    for (let i = 0; i < line.length - 1; i++) {
      const A = P(line[i], prof[k]), B = P(line[i + 1], prof[k])
      out.push({ p: [c, A, B], n: [n, n, n], uv: [[0.5, 0.5], [A[0] / w + 0.5, A[2] / d + 0.5], [B[0] / w + 0.5, B[2] / d + 0.5]] })
    }
  }
  return fixWinding(out)
}
// transforms one after another (each { point, normal }), the first applied first
export const chain = (...xs) => ({ point: (p) => xs.reduce((q, x) => x.point(q), p), normal: (n) => xs.reduce((q, x) => x.normal(q), n) })
// a raw RGBA image made in code, for textures: fn(u, v) gives [r, g, b] from 0 to 255
export function picture(w, h, fn) {
  const data = Buffer.alloc(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = fn(x / (w - 1), y / (h - 1)); data.set([c[0], c[1], c[2], 255], (y * w + x) * 4) }
  return { w, h, data }
}
