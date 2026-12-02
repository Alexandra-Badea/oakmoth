// A small WebGL2 renderer for the Oakmoth page, with no library: meshes made in code, the window's light
// and shadows, glass that bends and tints what's behind it, flames, and a finish like a photograph (a soft
// room round the table, a lens that softens what's out of focus, a glow round the flames). three.js would
// be 600 KB of script; this is a few KB.

// ---------- Maths (matrices are column-major, as WebGL expects) ----------
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k]
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l] }
export const lerp = (a, b, t) => a + (b - a) * t
export const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
// colours are written as in CSS (sRGB) and lit in linear light
export const linear = (hex) => [1, 3, 5].map((i) => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2))
export const mat = {
  perspective(fovy, aspect, near, far) {
    const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far)
    return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0])
  },
  ortho(l, r, b, t, n, f) {
    return new Float32Array([2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, -2 / (f - n), 0, -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1])
  },
  lookAt(eye, at, up = [0, 1, 0]) {
    const z = norm(sub(eye, at)), x = norm(cross(up, z)), y = cross(z, x)
    return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1])
  },
  mul(a, b) {
    const o = new Float32Array(16)
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
    return o
  },
  // translate, then rotate (y, then x, then z), then scale (a number, or [x, y, z])
  model(t = [0, 0, 0], r = [0, 0, 0], s = 1) {
    const [sx, sy, sz] = Array.isArray(s) ? s : [s, s, s]
    const cy = Math.cos(r[1]), syn = Math.sin(r[1]), cx = Math.cos(r[0]), sxn = Math.sin(r[0]), cz = Math.cos(r[2]), szn = Math.sin(r[2])
    const m00 = cy * cz + syn * sxn * szn, m01 = -cy * szn + syn * sxn * cz, m02 = syn * cx
    const m10 = cx * szn, m11 = cx * cz, m12 = -sxn
    const m20 = -syn * cz + cy * sxn * szn, m21 = syn * szn + cy * sxn * cz, m22 = cy * cx
    return new Float32Array([m00 * sx, m10 * sx, m20 * sx, 0, m01 * sy, m11 * sy, m21 * sy, 0, m02 * sz, m12 * sz, m22 * sz, 0, t[0], t[1], t[2], 1])
  },
  // a point through a matrix (with the divide)
  apply(m, p) {
    const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]
    const z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14], w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]
    return [x / w, y / w, z / w]
  },
}

// ---------- Meshes: { pos, nor, uv, idx } ----------
// Turned on a lathe: a profile of [radius, height] points. Its normal is the profile's direction turned
// outwards; a point given twice makes a sharp edge. a0..a1: only part of the way round (a label).
export function lathe(profile, segments = 96, { a0 = 0, a1 = Math.PI * 2 } = {}) {
  const n = profile.length
  const seg = (a, b) => { const dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy) || 1; return [dy / l, -dr / l] }
  const same = (a, b) => a && b && Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6
  const n2 = profile.map((p, i) => {
    const prev = profile[i - 1], next = profile[i + 1]
    if (!prev || same(prev, p)) return next ? seg(p, same(next, p) ? profile[i + 2] : next) : [0, 1]
    if (!next || same(next, p)) return seg(prev, p)
    const a = seg(prev, p), b = seg(p, next), l = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1
    return [(a[0] + b[0]) / l, (a[1] + b[1]) / l]
  })
  let length = 0
  const along = profile.map((p, i) => (i ? (length += Math.hypot(p[0] - profile[i - 1][0], p[1] - profile[i - 1][1])) : 0))
  const pos = [], nor = [], uv = [], idx = []
  for (let i = 0; i < n; i++) for (let j = 0; j <= segments; j++) {
    const a = a0 + ((a1 - a0) * j) / segments, c = Math.cos(a), s = Math.sin(a)
    pos.push(profile[i][0] * c, profile[i][1], profile[i][0] * s)
    nor.push(n2[i][0] * c, n2[i][1], n2[i][0] * s)
    uv.push(j / segments, along[i] / (length || 1))
  }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < segments; j++) {
    const a = i * (segments + 1) + j, b = a + segments + 1
    idx.push(a, b, a + 1, b, b + 1, a + 1)
  }
  return { pos, nor, uv, idx }
}
// a round corner as profile points, from angle a to b (radians) about [r, y]
export const arc = (r, y, rad, a, b, steps = 8) => Array.from({ length: steps + 1 }, (_, i) => { const t = a + ((b - a) * i) / steps; return [r + rad * Math.cos(t), y + rad * Math.sin(t)] })
// A tube along a curve c(t), t from 0 to 1, with radius r(t)
export function tube(c, r, steps = 24, around = 12) {
  const pos = [], nor = [], uv = [], idx = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, p = c(t)
    const T = norm(sub(c(Math.min(1, t + 1e-3)), c(Math.max(0, t - 1e-3))))
    const B = norm(cross(T, Math.abs(T[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), N = cross(B, T)
    for (let j = 0; j <= around; j++) {
      const a = (j / around) * Math.PI * 2, d = add(scale(B, Math.cos(a)), scale(N, Math.sin(a)))
      pos.push(...add(p, scale(d, r(t)))); nor.push(...d); uv.push(j / around, t)
    }
  }
  for (let i = 0; i < steps; i++) for (let j = 0; j < around; j++) { const a = i * (around + 1) + j, b = a + around + 1; idx.push(a, b, a + 1, b, b + 1, a + 1) }
  return { pos, nor, uv, idx }
}
// A box centred on the origin
export function box(sx, sy, sz) {
  const pos = [], nor = [], uv = [], idx = []
  const faces = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, -1]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [0, 0, -1], [1, 0, 0]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]]]
  const h = [sx / 2, sy / 2, sz / 2]
  for (const [n, u, v] of faces) {
    const base = pos.length / 3
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(...[0, 1, 2].map((k) => (n[k] + u[k] * a + v[k] * b) * h[k])); nor.push(...n); uv.push(a * 0.5 + 0.5, b * 0.5 + 0.5)
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }
  return { pos, nor, uv, idx }
}
// A sheet over x from x0 to x1 and z from z0 to z1, nx by nz squares, its height from h(x, z) (a cloth)
export function sheet(nx, nz, h = () => 0, [x0, x1, z0, z1] = [-1, 1, -1, 1]) {
  const pos = [], nor = [], uv = [], idx = [], e = 1e-2
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = x0 + ((x1 - x0) * i) / nx, z = z0 + ((z1 - z0) * j) / nz
    pos.push(x, h(x, z), z)
    nor.push(...norm([-(h(x + e, z) - h(x - e, z)) / (2 * e), 1, -(h(x, z + e) - h(x, z - e)) / (2 * e)]))
    uv.push(i / nx, j / nz)
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + nx + 1; idx.push(a, b, a + 1, b, b + 1, a + 1) }
  return { pos, nor, uv, idx }
}
// A square standing up, x from -1 to 1 and y from 0 to 1, for flames and glows that face the camera
export const card = () => ({ pos: [-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], nor: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] })

// ---------- Shaders (GLSL ES 3.0) ----------
const HEAD = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
`
// The light of the room, shared by every surface. Units are centimetres; y is up.
const COMMON = `
uniform vec3 uEye; uniform float uTime; uniform vec2 uViewport; uniform float uPass; uniform float uExposure;
uniform vec3 uSunDir; uniform vec3 uSun; uniform vec3 uSky; uniform vec3 uGround;
uniform vec4 uFlame[4]; uniform vec3 uFlameTint[4]; uniform vec3 uFlameC;
uniform mat4 uShadowVP; uniform sampler2DShadow uShadow;
uniform vec4 uWin; uniform float uLights;
uniform sampler2D uRoomDay; uniform sampler2D uRoomNight; uniform float uRoomOn; uniform float uDark; uniform float uAmb;
uniform vec3 uRoomMin; uniform vec3 uRoomMax; uniform vec3 uRoomAt; uniform vec2 uNearFar;
// The room round the table: a panorama traced from just above the jar (room-day, room-night), its light
// squeezed into 8 bits as v / (1 + v) and gamma; looked up where a ray from p meets the room's walls, so it
// moves the way the real room would as the camera goes round
vec3 roomDecode(vec3 s) { vec3 x = pow(s, vec3(2.2)); return x / max(1.0 - x, 0.002); }
vec3 roomDir(vec3 p, vec3 d) {
  d += vec3(equal(d, vec3(0.0))) * 1e-6;
  vec3 tf = max((uRoomMax - p) / d, (uRoomMin - p) / d);
  return normalize(p + d * min(min(tf.x, tf.y), tf.z) - uRoomAt);
}
vec3 roomAt(vec3 dir, float lod) {
  vec2 uv = vec2(atan(dir.x, -dir.z) / 6.2831853 + 0.5, 0.5 - asin(clamp(dir.y, -1.0, 1.0)) / 3.14159265);
  // (only the one that's showing, except between day and evening)
  if (uDark <= 0.001) return roomDecode(textureLod(uRoomDay, uv, lod).rgb);
  if (uDark >= 0.999) return roomDecode(textureLod(uRoomNight, uv, lod).rgb);
  return mix(roomDecode(textureLod(uRoomDay, uv, lod).rgb), roomDecode(textureLod(uRoomNight, uv, lod).rgb), uDark);
}
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; } return s; }
// The sun through the window: shadows from the shadow map, and the window's frame and bars (uWin: the
// panes' size and the bars' width in the light's view, and how soft their edges are)
float sunlight(vec3 p, vec3 n) {
  vec4 q = uShadowVP * vec4(p + n * 0.12, 1.0);
  vec3 s = q.xyz / q.w * 0.5 + 0.5;
  if (s.x <= 0.0 || s.x >= 1.0 || s.y <= 0.0 || s.y >= 1.0) return 0.0;
  float lit = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) lit += texture(uShadow, vec3(s.xy + vec2(i, j) * 0.0009, s.z - 0.002));
  lit /= 9.0;
  vec2 c = (s.xy - 0.5) / uWin.xy + 0.5;
  vec2 f = abs(fract(c) - 0.5) * 2.0;
  float bars = smoothstep(1.0 - uWin.z - uWin.w, 1.0 - uWin.z + uWin.w, max(f.x, f.y));
  float frame = smoothstep(0.5 + uWin.w * 2.0, 0.5 - uWin.w * 2.0, max(abs(c.x - 0.5), abs(c.y - 0.5)) / 2.0);
  return lit * (1.0 - bars) * frame;
}
// candlelight: wrapped round the surface, softer far away, coloured by the glass it shines through
vec3 flames(vec3 p, vec3 n, float wrap) {
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    if (uFlame[i].w <= 0.0) continue;
    vec3 d = uFlame[i].xyz - p;
    float l2 = dot(d, d);
    float nl = max((dot(n, d * inversesqrt(l2)) + wrap) / (1.0 + wrap), 0.0);
    vec3 tint = mix(uFlameTint[i], vec3(1.0), smoothstep(-0.5, 0.8, p.y - uFlame[i].y + 1.2));
    c += uFlameC * tint * uFlame[i].w * nl / (1.0 + l2 * 0.018);
  }
  return c;
}
// The room in reflections, seen from p: the panorama, blurrier on rougher things. Until it has loaded, a
// stand-in: darker below, warm walls, and the window with its bars on the sun's side
vec3 env(vec3 p, vec3 r, float rough) {
  if (uRoomOn > 0.5) return roomAt(roomDir(p, r), 1.0 + rough * 6.5);
  vec3 c = mix(uGround, uSky, smoothstep(-0.35, 0.65, r.y));
  float facing = dot(r, uSunDir);
  if (facing > 0.0) {
    vec3 u = normalize(cross(uSunDir, vec3(0.0, 1.0, 0.0))), v = cross(u, uSunDir);
    vec2 w = vec2(dot(r, u), dot(r, v)) / facing;
    float soft = 0.02 + rough * 0.5;
    float pane = smoothstep(0.42 + soft, 0.42 - soft, abs(w.x)) * smoothstep(0.62 + soft, 0.62 - soft, abs(w.y));
    float bars = smoothstep(0.03 + soft, 0.012, abs(w.x)) + smoothstep(0.03 + soft, 0.012, abs(w.y - 0.1));
    c += uSun * 0.55 * pane * (1.0 - clamp(bars, 0.0, 1.0) * 0.85);
  }
  return c;
}
// the light all round a surface facing n: the room's panorama, blurred right down
vec3 ambient(vec3 n) {
  if (uRoomOn > 0.5) return roomAt(n, 6.5) * uAmb;
  return mix(uGround, uSky, n.y * 0.5 + 0.5);
}
float ggx(float nh, float a) { float a2 = a * a; float d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (3.14159 * d * d); }
vec3 brdf(vec3 n, vec3 v, vec3 l, vec3 lc, vec3 albedo, float rough, float spec) {
  vec3 h = normalize(l + v);
  float nl = max(dot(n, l), 0.0), nv = max(dot(n, v), 1e-3), nh = max(dot(n, h), 0.0), vh = max(dot(v, h), 0.0);
  float a = max(rough * rough, 0.002), k = a * 0.5;
  float F = 0.04 + 0.96 * pow(1.0 - vh, 5.0);
  float vis = 0.25 / ((nv * (1.0 - k) + k) * (nl * (1.0 - k) + k));
  return (albedo * (1.0 - F) / 3.14159 + spec * ggx(nh, a) * vis * F) * lc * nl;
}
vec3 aces(vec3 x) { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
out vec4 oColor;
// Finished like a photograph: exposure, a film curve, a little vignette and grain. The first pass (what
// the glass looks through) keeps the light as it is, squeezed into 0..1.
vec4 finish(vec3 c) {
  // (with how far away it is, for the lens's blur)
  if (uPass > 0.5) return vec4(c / (1.0 + c), uNearFar.x * uNearFar.y / (uNearFar.y - gl_FragCoord.z * (uNearFar.y - uNearFar.x)));
  vec3 o = pow(aces(c * uExposure), vec3(1.0 / 2.2));
  vec2 q = gl_FragCoord.xy / uViewport - 0.5;
  o *= 1.0 - 0.55 * dot(q, q);
  // a dither too fine to see, that stays put (grain that changed every frame made the dark parts shimmer)
  o += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  return vec4(o, 1.0);
}
`
const VERT = HEAD + `
in vec3 aPos; in vec3 aNor; in vec2 aUv;
uniform mat4 uModel; uniform mat4 uView; uniform mat4 uProj; uniform float uWobble; uniform float uTime;
out vec3 vWorld; out vec3 vNor; out vec3 vObj; out vec2 vUv;
void main() {
  vec3 p = aPos;
  // the stream of wax sways a little as it pours
  p.xz += uWobble * vec2(sin(p.y * 1.9 + uTime * 8.0), cos(p.y * 1.4 + uTime * 6.5)) * 0.045;
  vec4 w = uModel * vec4(p, 1.0);
  vWorld = w.xyz; vNor = mat3(uModel) * aNor; vObj = aPos; vUv = aUv;
  gl_Position = uProj * uView * w;
}
`
// Everything that isn't glass or fire: cloth, wood, the wall, wax, paper, metal, ceramic
const SURFACE = HEAD + COMMON + `
in vec3 vWorld; in vec3 vNor; in vec3 vObj; in vec2 vUv;
uniform vec3 uColor; uniform float uRough; uniform float uSpec; uniform float uKind;
uniform sampler2D uMap; uniform float uGlow; uniform vec3 uGlowAt; uniform float uClipTop; uniform float uClipBottom;
uniform vec4 uCaustic[4]; uniform vec3 uCausticTint[4]; uniform vec3 uFilter; uniform vec4 uJar[4];
void main() {
  if (vObj.y > uClipTop || vObj.y < uClipBottom) discard;
  vec3 n = normalize(vNor), v = normalize(uEye - vWorld);
  bool back = dot(n, v) < 0.0;
  if (back) n = -n;
  vec3 albedo = uColor, glow = vec3(0.0);
  float rough = uRough, spec = uSpec, wrap = 0.0;
  int kind = int(uKind + 0.5);
  if (kind == 1) {
    // linen: threads both ways with slubs; further away the weave melts, as if out of focus
    vec2 p = vWorld.xz;
    float far = smoothstep(35.0, 95.0, length(vWorld - uEye));
    float wu = abs(sin(p.x * 17.0)), wv = abs(sin(p.y * 17.0));
    float s1 = fbm(vec3(p.x * 0.6, p.y * 2.6, 3.1)), s2 = fbm(vec3(p.y * 0.6, p.x * 2.6, 7.7));
    float weave = 0.5 * wu * (0.7 + 0.6 * s1) + 0.5 * wv * (0.7 + 0.6 * s2);
    albedo *= mix(0.84 + 0.24 * weave, 0.96, far) * (0.94 + 0.1 * fbm(vec3(p * 0.07, 1.0)));
    wrap = 0.25;
  } else if (kind == 2 || kind == 8) {
    // oak: rings across the grain, fine grain along it. The table (8) is boards 16.5 cm wide, each its own
    // shade with a fine line between them; its grain fades where it's too fine for the pixels, so it doesn't
    // shimmer as the camera moves
    vec3 q = kind == 8 ? vWorld : vObj;
    float board = kind == 8 ? floor(q.z / 16.5) : 0.0;
    float fine = clamp(1.6 - fwidth(q.z) * 9.0, 0.0, 1.0), finer = clamp(1.6 - fwidth(q.z) * 60.0, 0.0, 1.0);
    float r = fract(q.z * 2.2 + fbm(q * vec3(0.05, 1.5, 1.5) + board * 3.7) * 2.5);
    float rings = 0.55 * smoothstep(0.0, 0.2, r) * (1.0 - smoothstep(0.5, 1.0, r));
    albedo = mix(uColor, uColor * 0.62, mix(0.2, rings, fine) + 0.3 * mix(0.5, fbm(q * vec3(0.4, 30.0, 30.0)), finer));
    if (kind == 8) {
      albedo *= 0.86 + 0.22 * hash(vec3(board, 3.0, 5.0));
      float edge = min(fract(q.z / 16.5), 1.0 - fract(q.z / 16.5)) * 16.5;
      albedo *= mix(0.45, 1.0, mix(1.0, smoothstep(0.03, 0.1, edge), fine));
    }
  } else if (kind == 3) {
    albedo *= 0.93 + 0.09 * fbm(vWorld * 0.05) + 0.04 * fbm(vWorld * 0.6);
  } else if (kind == 4) {
    // wax: soft and a little translucent, glowing round the flame when it's lit
    albedo *= 0.96 + 0.06 * fbm(vObj * 2.5);
    wrap = 0.7;
    float d = length(vWorld - uGlowAt);
    glow = uFlameC * uGlow * (1.6 * exp(-d * d / 6.0) + 0.45 * exp(-d * d / 30.0));
  } else if (kind == 5) {
    // the label, printed on paper; from inside the jar you see the back of it
    albedo = back ? uColor : pow(texture(uMap, vec2(1.0 - vUv.x, 1.0 - vUv.y)).rgb, vec3(2.2));
    wrap = 0.3;
    // paper lets some of the flame's light through from behind
    glow = back ? vec3(0.0) : uFlameC * uFilter * uGlow * 0.32 * albedo;
  } else if (kind == 7) {
    // speckled stoneware
    albedo = mix(albedo, vec3(0.06, 0.045, 0.035), smoothstep(0.83, 0.9, noise(vObj * 9.0)));
  }
  float sun = sunlight(vWorld, n);
  vec3 c;
  if (kind == 6) {
    // metal: only reflections, tinted by the metal
    float nv = max(dot(n, v), 0.0);
    vec3 F = uColor + (1.0 - uColor) * pow(1.0 - nv, 5.0);
    c = env(vWorld, reflect(-v, n), rough) * F + brdf(n, v, uSunDir, uSun * sun, vec3(0.0), rough, 1.0) * uColor;
    c += flames(vWorld, n, 0.0) * uColor * 0.15;
  } else {
    float nl = (dot(n, uSunDir) + wrap) / (1.0 + wrap);
    float ao = 1.0;
    if (kind == 1) for (int i = 0; i < 4; i++) {
      if (uJar[i].w <= 0.0) continue;
      float d = length(vWorld.xz - uJar[i].xy);
      ao *= 1.0 - 0.6 * smoothstep(uJar[i].z * 1.55, uJar[i].z * 0.92, d);
    }
    // light that reaches the wax has come through its glass (the label is outside it)
    vec3 filt = kind == 5 ? vec3(1.0) : uFilter;
    c = (brdf(n, v, uSunDir, uSun * sun, vec3(0.0), rough, spec) + albedo * uSun * sun * max(nl, 0.0) / 3.14159) * filt;
    c += albedo * ambient(n) * filt * ao;
    c += albedo * flames(vWorld, n, wrap) / 3.14159;
    float nv = max(dot(n, v), 0.0);
    c += env(vWorld, reflect(-v, n), rough) * (0.04 + 0.96 * pow(1.0 - nv, 5.0)) * spec;
    // the window's light gathered by a glass jar into a bright, coloured patch on the cloth
    if (kind == 1) for (int i = 0; i < 4; i++) {
      if (uCaustic[i].w <= 0.0) continue;
      vec2 d = (vWorld.xz - uCaustic[i].xy) / uCaustic[i].z;
      c += uSun * uCausticTint[i] * exp(-dot(d, d) * 2.5) * uCaustic[i].w * (0.7 + 0.6 * noise(vWorld * 1.5));
    }
  }
  oColor = finish(c + glow);
}
`
// Glass: what's behind it (the first pass), bent by the curve of the jar and tinted by the glass, deeper
// where it's seen at a slant; the room and the window reflected on top
const GLASS = HEAD + COMMON + `
in vec3 vWorld; in vec3 vNor; in vec3 vObj; in vec2 vUv;
uniform sampler2D uScene; uniform mat4 uView; uniform vec3 uTint; uniform float uThick; uniform float uBend;
vec3 behind(vec2 uv) { vec3 e = texture(uScene, clamp(uv, 0.001, 0.999)).rgb; return e / max(1.0 - e, 0.001); }
void main() {
  vec3 n = normalize(vNor), v = normalize(uEye - vWorld);
  if (dot(n, v) < 0.0) n = -n;
  float nv = max(dot(n, v), 0.0);
  vec2 uv = gl_FragCoord.xy / uViewport;
  vec3 vn = mat3(uView) * n;
  vec2 off = vn.xy * uBend * (0.35 + 0.65 * (1.0 - nv));
  // a hint of colour fringing, as real glass does at its edges
  vec3 b = vec3(behind(uv - off * 0.97).r, behind(uv - off).g, behind(uv - off * 1.04).b);
  vec3 tint = pow(uTint, vec3(uThick / max(nv, 0.18)));
  float F = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
  vec3 r = reflect(-v, n);
  vec3 c = b * tint * (1.0 - F) + env(vWorld, r, 0.02) * (F * 1.7 + 0.025);
  // the sun's own sparkle on the glass (broad enough not to flicker from pixel to pixel as things move)
  vec3 h = normalize(uSunDir + v);
  c += uSun * pow(max(dot(n, h), 0.0), 260.0) * 2.0 * sunlight(vWorld, n);
  c += flames(vWorld, n, 0.0) * 0.06 * tint;
  oColor = finish(c);
}
`
const BILLBOARD = HEAD + `
in vec3 aPos; in vec2 aUv;
uniform mat4 uView; uniform mat4 uProj; uniform vec3 uCenter; uniform vec2 uSize; uniform float uCentered;
out vec2 vUv;
void main() {
  vec3 right = vec3(uView[0][0], uView[1][0], uView[2][0]);
  vec3 up = mix(vec3(0.0, 1.0, 0.0), vec3(uView[0][1], uView[1][1], uView[2][1]), uCentered);
  vec3 w = uCenter + right * aPos.x * uSize.x + up * (aPos.y - 0.5 * uCentered) * uSize.y;
  vUv = aUv;
  gl_Position = uProj * uView * vec4(w, 1.0);
}
`
// A candle flame: blue at the root, a bright core, an orange tip. How tall it stands and how far its tip
// leans come from the scene (uFlick, uSway), the same numbers its light follows
const FLAME = HEAD + COMMON + `
in vec2 vUv; uniform float uSway; uniform float uFlick; uniform float uAmt;
void main() {
  vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y);
  float sway = uSway * 0.5 * p.y * p.y;
  float h = p.y / uFlick;
  float width = 0.62 * pow(max(sin(3.14159 * pow(clamp(h, 0.0, 1.0), 0.6)), 0.0), 0.9) + 1e-3;
  float x = abs(p.x - sway) / width;
  float body = (1.0 - smoothstep(0.55, 1.0, x)) * smoothstep(0.0, 0.06, h) * (1.0 - smoothstep(0.78, 1.0, h));
  float core = (1.0 - smoothstep(0.2, 0.75, x)) * smoothstep(0.1, 0.22, h) * (1.0 - smoothstep(0.45, 0.7, h));
  vec3 col = mix(vec3(0.25, 0.35, 1.0) * 0.5, vec3(1.0, 0.55, 0.16), smoothstep(0.05, 0.25, h));
  col = mix(col, vec3(1.0, 0.86, 0.6) * 2.2, core);
  col *= 1.0 - 0.6 * smoothstep(0.55, 1.0, h);
  float a = body * uAmt;
  oColor = vec4(col * a * 5.0, a);
}
`
// The glow round a flame, as a lens sees it
const GLOW = HEAD + COMMON + `
in vec2 vUv; uniform float uAmt; uniform vec3 uGlowC;
void main() {
  vec2 q = vUv * 2.0 - 1.0;
  float r2 = dot(q, q);
  float a = (exp(-r2 * 18.0) * 0.55 + exp(-r2 * 3.5) * 0.3) * (1.0 - smoothstep(0.7, 1.0, r2)) * uAmt;
  oColor = vec4(uGlowC * a, 0.0);
}
`
const FULL = HEAD + `
in vec3 aPos; out vec2 vUv;
void main() { vUv = aPos.xy * 0.5 + 0.5; gl_Position = vec4(aPos.xy, 0.0, 1.0); }
`
const BLIT = HEAD + COMMON + `
in vec2 vUv; uniform sampler2D uScene;
void main() { vec3 e = texture(uScene, vUv).rgb; oColor = finish(e / max(1.0 - e, 0.001)); }
`
const DEPTH_FS = HEAD + `
out vec4 oColor;
void main() { oColor = vec4(0.0); }
`
const COPY = HEAD + `
in vec2 vUv; uniform sampler2D uScene; out vec4 oColor;
void main() { oColor = vec4(texture(uScene, vUv).rgb, 1.0); }
`
// The room behind everything, out of focus: the panorama along each pixel's ray, looked at seven times
// round a little circle (uBlur, in radians) for a lens's soft blur. uProjK: what the projection does to x
// and y (its scale, and how far it moves the picture to put the subject off centre)
const BG = HEAD + COMMON + `
in vec2 vUv; uniform mat4 uView; uniform vec4 uProjK; uniform float uBlur; uniform float uBlurLod;
void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 e = vec3((ndc.x - uProjK.z) / uProjK.x, (ndc.y - uProjK.w) / uProjK.y, -1.0);
  vec3 d = normalize(transpose(mat3(uView)) * e);
  vec3 dir = roomDir(uEye, d);
  vec3 u = normalize(cross(dir, vec3(0.0, 1.0, 0.0))), v = cross(u, dir);
  vec3 c = roomAt(dir, uBlurLod) * 0.2;
  for (int i = 0; i < 5; i++) { float a = float(i) * 1.2566371 + 0.4; c += roomAt(normalize(dir + (u * cos(a) + v * sin(a)) * uBlur), uBlurLod + 0.4) * 0.16; }
  // far away (for the lens pass, which barely blurs it again)
  oColor = vec4(finish(c).rgb, 400.0);
}
`
// The lens: what's nearer or further than the focus softens, more the further it is from it. Each pixel
// gathers the pixels round it whose own blur reaches it; something behind can't blur over a sharp thing in
// front. uLens: the focus (cm), how many pixels of blur per 1/cm away from it, the most blur (pixels)
const DOF = HEAD + `
in vec2 vUv; uniform sampler2D uScene; uniform vec2 uViewport; uniform vec3 uLens; out vec4 oColor;
// (less than a pixel of blur counts as sharp)
float coc(float z) { return clamp(abs(1.0 / uLens.x - 1.0 / max(z, 1.0)) * uLens.y - 0.75, 0.0, uLens.z); }
void main() {
  vec4 c0 = texture(uScene, vUv);
  float r0 = coc(c0.a);
  // it looks as far round as its own blur: a sharp pixel only at itself, so it stays sharp
  if (r0 < 0.4) { oColor = c0; return; }
  float reachOut = min(r0 * 1.15 + 1.0, uLens.z);
  vec3 sum = c0.rgb;
  float wsum = 1.0;
  for (int i = 0; i < 20; i++) {
    float k = (float(i) + 0.5) / 20.0, a = float(i) * 2.3999632;
    vec2 o = vec2(cos(a), sin(a)) * sqrt(k) * reachOut;
    vec4 s = texture(uScene, vUv + o / uViewport);
    float rs = coc(s.a);
    float reach = s.a > c0.a ? min(rs, r0) : rs;
    float w = clamp(reach - length(o) + 1.0, 0.0, 1.0);
    sum += s.rgb * w;
    wsum += w;
  }
  oColor = vec4(sum / wsum, c0.a);
}
`

// ---------- The renderer ----------
// Each frame: the window's shadow map; the room into a first picture (smooth-edged), which the glass looks
// through; then that picture, the glass, the labels' fronts and the flames' glow into the final one.
export class Renderer {
  constructor(canvas, { keep = false } = {}) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, preserveDrawingBuffer: keep, powerPreference: 'high-performance' })
    if (!gl) throw new Error('no webgl2')
    this.gl = gl
    this.canvas = canvas
    this.float = !!gl.getExtension('EXT_color_buffer_float')
    this.samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0)
    this.programs = {
      surface: this.program(VERT, SURFACE), glass: this.program(VERT, GLASS), depth: this.program(VERT, DEPTH_FS),
      flame: this.program(BILLBOARD, FLAME), glow: this.program(BILLBOARD, GLOW), blit: this.program(FULL, BLIT), copy: this.program(FULL, COPY),
      bg: this.program(FULL, BG), dof: this.program(FULL, DOF),
    }
    this.full = this.mesh({ pos: [-1, -1, 0, 3, -1, 0, -1, 3, 0], nor: [0, 0, 1, 0, 0, 1, 0, 0, 1], uv: [0, 0, 2, 0, 0, 2], idx: [0, 1, 2] })
    // the shadow map: compared as it's read, so its edges come out soft
    const S = (this.shadowSize = 2048)
    this.shadowTex = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, S, S)
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
    this.shadowFb = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFb)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0)
    gl.drawBuffers([gl.NONE])
    gl.readBuffer(gl.NONE)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    this.white = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, this.white)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]))
    this.w = this.h = 0
  }
  program(vs, fs) {
    const gl = this.gl
    const make = (type, src) => {
      const s = gl.createShader(type)
      gl.shaderSource(s, src)
      gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s))
      return s
    }
    const p = gl.createProgram()
    gl.attachShader(p, make(gl.VERTEX_SHADER, vs))
    gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs))
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p))
    const uni = {}, samplers = []
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const u = gl.getActiveUniform(p, i)
      const name = u.name.replace(/\[0\]$/, '')
      uni[name] = { loc: gl.getUniformLocation(p, u.name), type: u.type }
      // every texture gets a unit of its own (two kinds of texture can't share one)
      if (u.type === gl.SAMPLER_2D || u.type === gl.SAMPLER_2D_SHADOW) samplers.push({ name, loc: uni[name].loc, shadow: u.type === gl.SAMPLER_2D_SHADOW })
    }
    const attrs = {}
    for (const a of ['aPos', 'aNor', 'aUv']) attrs[a] = gl.getAttribLocation(p, a)
    return { p, uni, attrs, samplers }
  }
  mesh(m) {
    const gl = this.gl
    const buf = (data, target, Type) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, new Type(data), gl.STATIC_DRAW); return b }
    return { pos: buf(m.pos, gl.ARRAY_BUFFER, Float32Array), nor: buf(m.nor, gl.ARRAY_BUFFER, Float32Array), uv: buf(m.uv, gl.ARRAY_BUFFER, Float32Array), idx: buf(m.idx, gl.ELEMENT_ARRAY_BUFFER, Uint32Array), count: m.idx.length }
  }
  // a picture as a texture; around: it wraps round sideways (a panorama)
  texture(source, { around = false } = {}) {
    const gl = this.gl
    const t = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, around ? gl.REPEAT : gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  }
  // the pictures each frame draws into, made again when the canvas changes size
  size(width, height, dpr) {
    const gl = this.gl
    const w = Math.max(1, Math.round(width * dpr)), h = Math.max(1, Math.round(height * dpr))
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h }
    if (w === this.w && h === this.h) return
    this.w = w
    this.h = h
    for (const o of this.made || []) (o instanceof WebGLTexture ? gl.deleteTexture(o) : o instanceof WebGLFramebuffer ? gl.deleteFramebuffer(o) : gl.deleteRenderbuffer(o))
    this.made = []
    const fmt = this.float ? gl.RGBA16F : gl.RGBA8
    const rb = (format) => {
      const r = gl.createRenderbuffer()
      gl.bindRenderbuffer(gl.RENDERBUFFER, r)
      if (this.samples) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, this.samples, format, w, h)
      else gl.renderbufferStorage(gl.RENDERBUFFER, format, w, h)
      this.made.push(r)
      return r
    }
    const tex = (format) => {
      const t = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h)
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v)
      this.made.push(t)
      return t
    }
    const fb = (color, depth, isTex) => {
      const f = gl.createFramebuffer()
      gl.bindFramebuffer(gl.FRAMEBUFFER, f)
      if (isTex) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0)
      else gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, color)
      if (depth) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth)
      this.made.push(f)
      return f
    }
    const depth = rb(gl.DEPTH_COMPONENT24)
    this.fbRoom = fb(rb(fmt), depth)
    this.sceneTex = tex(fmt)
    this.fbScene = fb(this.sceneTex, null, true)
    this.lensTex = tex(fmt)
    this.fbLens = fb(this.lensTex, null, true)
    this.fbFinal = fb(rb(gl.RGBA8), depth)
    this.finalTex = tex(gl.RGBA8)
    this.fbOut = fb(this.finalTex, null, true)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  }
  // the passes
  shadowPass() {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFb)
    gl.viewport(0, 0, this.shadowSize, this.shadowSize)
    gl.depthMask(true)
    gl.clear(gl.DEPTH_BUFFER_BIT)
  }
  roomPass() {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbRoom)
    gl.viewport(0, 0, this.w, this.h)
    gl.depthMask(true)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
  }
  // the room, smooth-edged, becomes a picture the glass can look through: through the lens (lens: its
  // uLens), where the pictures keep how far away each pixel is (not on the oldest phones, which can't)
  finalPass(lens) {
    const gl = this.gl
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fbRoom)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fbScene)
    gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    this.viewTex = this.sceneTex
    if (lens && this.float) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbLens)
      gl.viewport(0, 0, this.w, this.h)
      this.draw(this.full, 'dof', { uScene: this.sceneTex, uViewport: [this.w, this.h], uLens: lens }, { depthTest: false, depthWrite: false })
      this.viewTex = this.lensTex
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbFinal)
    gl.viewport(0, 0, this.w, this.h)
  }
  present() {
    const gl = this.gl
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.fbFinal)
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.fbOut)
    gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.w, this.h)
    this.draw(this.full, 'copy', { uScene: this.finalTex }, { depthTest: false, depthWrite: false })
  }
  // one mesh with one program. u: uniforms by name (numbers, arrays, matrices, textures).
  // o: blend ('add' or 'alpha'), depthTest, depthWrite, cull ('back' or 'front')
  draw(mesh, name, u, o = {}) {
    const gl = this.gl
    const prog = this.programs[name]
    gl.useProgram(prog.p)
    for (const [attr, b, size] of [['aPos', mesh.pos, 3], ['aNor', mesh.nor, 3], ['aUv', mesh.uv, 2]]) {
      const at = prog.attrs[attr]
      if (at < 0) continue
      gl.bindBuffer(gl.ARRAY_BUFFER, b)
      gl.enableVertexAttribArray(at)
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0)
    }
    prog.samplers.forEach((sm, i) => {
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.bindTexture(gl.TEXTURE_2D, u[sm.name] instanceof WebGLTexture ? u[sm.name] : sm.shadow ? this.shadowTex : this.white)
      gl.uniform1i(sm.loc, i)
    })
    for (const [k, v] of Object.entries(u)) {
      const x = prog.uni[k]
      if (!x || v == null || v instanceof WebGLTexture) continue
      switch (x.type) {
        case gl.FLOAT: typeof v === 'number' ? gl.uniform1f(x.loc, v) : gl.uniform1fv(x.loc, v); break
        case gl.FLOAT_VEC2: gl.uniform2fv(x.loc, v); break
        case gl.FLOAT_VEC3: gl.uniform3fv(x.loc, v); break
        case gl.FLOAT_VEC4: gl.uniform4fv(x.loc, v); break
        case gl.FLOAT_MAT4: gl.uniformMatrix4fv(x.loc, false, v); break
      }
    }
    if (o.blend) {
      gl.enable(gl.BLEND)
      // (the alpha stays: in the room's picture it is how far away things are)
      if (o.blend === 'add') gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE)
      else gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE)
    } else gl.disable(gl.BLEND)
    o.depthTest === false ? gl.disable(gl.DEPTH_TEST) : gl.enable(gl.DEPTH_TEST)
    gl.depthMask(o.depthWrite ?? !o.blend)
    if (o.cull) { gl.enable(gl.CULL_FACE); gl.cullFace(o.cull === 'front' ? gl.FRONT : gl.BACK) } else gl.disable(gl.CULL_FACE)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.idx)
    gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_INT, 0)
    for (const at of Object.values(prog.attrs)) if (at >= 0) gl.disableVertexAttribArray(at)
  }
}
