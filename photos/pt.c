// pt: a small path tracer for product photographs.
//   gcc -O3 -march=native -fopenmp pt.c -o pt -lm
//   ./pt scene.bin out.ppm [spp] [scale]
// The scene (triangles, materials, textures, lights, camera, finishing) is written by scene.mjs.
// Light: the window and other area lights and the flame's light are sampled directly; everything else
// comes from bounces. Glass refracts and tints by thickness (Beer's law); for shadows it lets light
// through with its tint, so a candle in a jar still lights the room. Finishing: exposure, white balance,
// bloom round bright lights, ACES tone curve, vignette and fine grain, as in a photograph.
#include <math.h>
#include <omp.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define PI 3.14159265358979f
typedef struct { float x, y, z; } V;
static inline V v3(float x, float y, float z) { V r = { x, y, z }; return r; }
static inline V add(V a, V b) { return v3(a.x + b.x, a.y + b.y, a.z + b.z); }
static inline V sub(V a, V b) { return v3(a.x - b.x, a.y - b.y, a.z - b.z); }
static inline V mul(V a, float s) { return v3(a.x * s, a.y * s, a.z * s); }
static inline V vmul(V a, V b) { return v3(a.x * b.x, a.y * b.y, a.z * b.z); }
static inline float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static inline V cross(V a, V b) { return v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
static inline float len(V a) { return sqrtf(dot(a, a)); }
static inline V norm(V a) { float l = len(a); return l > 0 ? mul(a, 1 / l) : a; }
static inline float maxc(V a) { return fmaxf(a.x, fmaxf(a.y, a.z)); }
static inline float lum(V a) { return 0.2126f * a.x + 0.7152f * a.y + 0.0722f * a.z; }
static inline V vexp(V a) { return v3(expf(a.x), expf(a.y), expf(a.z)); }
static inline V lerpv(V a, V b, float t) { return add(mul(a, 1 - t), mul(b, t)); }
static inline float clampf(float x, float a, float b) { return x < a ? a : x > b ? b : x; }
static inline float smoothf(float a, float b, float x) { float t = clampf((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
static inline float fractf(float x) { return x - floorf(x); }

typedef struct { uint64_t s; } Rng;
static inline uint32_t pcg(Rng *r) {
  uint64_t old = r->s;
  r->s = old * 6364136223846793005ULL + 1442695040888963407ULL;
  uint32_t x = (uint32_t)(((old >> 18u) ^ old) >> 27u), rot = (uint32_t)(old >> 59u);
  return (x >> rot) | (x << ((-rot) & 31));
}
static inline float rnd(Rng *r) { return (pcg(r) >> 8) * (1.0f / 16777216.0f); }

// ---------- Scene ----------
enum { DIFFUSE, COATED, METAL, GLASS, EMISSIVE, PASS };
// F_NOCAM: casts shadows and is seen in bounces, but the camera looks straight through it
enum { F_NOSHADOW = 1, F_GLOW = 4, F_THIN = 8, F_NOCAM = 16 };
enum { T_IMAGE, T_LINEN, T_WOOD, T_PLASTER, T_FLAME, T_SPECKLE, T_PAPER, T_WAX, T_MARBLE, T_PLANAR };
typedef struct { V p0, e1, e2; } Tri;
typedef struct { V n0, n1, n2; float uv[6]; int mat; } TriInfo;
typedef struct { float mn[3], mx[3]; int start, count, left; } Node;
typedef struct { int kind, w, h; float p[12]; unsigned char *px; } Tex;
typedef struct { int type; V albedo; float rough, ior; V absorb, emit; int tex, bump; float bumpScale, coat, trans; int flags; V shadowTint; float p[8]; } Mat;
// gobo: a window frame between the light and the room (centre, half axes, bar width): light passes only
// through the panes
typedef struct { V c, a, b, e; int visible; V n; float area; int gobo; V gc, gu, gv; float bar; } Quad;
typedef struct { V c; float r; V e; } Sph;

static Tri *tris; static TriInfo *info; static int ntri, *tidx;
static Node *nodes; static int nnodes;
static Tex *texs; static int ntex;
static Mat *mats; static int nmat;
static Quad *quads; static int nquad;
static Sph *sphs; static int nsph;
static float lightCdf[64]; static int nlights; static float lightTotal;
static struct { V pos, target, up; float fov, aperture, focus; int w, h, spp, maxDepth; float exposure; } cam;
static struct { float bloom, threshold, vignette, grain; V wb; float clampInd, contrast, lift; } post;
static V envTop, envHorizon, envBottom;

static float rf(FILE *f) { float x; if (fread(&x, 4, 1, f) != 1) { fprintf(stderr, "scene: short read\n"); exit(1); } return x; }
static int ri(FILE *f) { int x; if (fread(&x, 4, 1, f) != 1) { fprintf(stderr, "scene: short read\n"); exit(1); } return x; }
static V rv(FILE *f) { float x = rf(f), y = rf(f), z = rf(f); return v3(x, y, z); }

static void load(const char *path) {
  FILE *f = fopen(path, "rb");
  if (!f) { perror(path); exit(1); }
  char magic[4];
  if (fread(magic, 1, 4, f) != 4 || memcmp(magic, "PTS1", 4)) { fprintf(stderr, "not a scene\n"); exit(1); }
  cam.pos = rv(f); cam.target = rv(f); cam.up = rv(f);
  cam.fov = rf(f); cam.aperture = rf(f); cam.focus = rf(f);
  cam.w = ri(f); cam.h = ri(f); cam.spp = ri(f); cam.maxDepth = ri(f); cam.exposure = rf(f);
  post.bloom = rf(f); post.threshold = rf(f); post.vignette = rf(f); post.grain = rf(f); post.wb = rv(f);
  post.clampInd = rf(f); post.contrast = rf(f); post.lift = rf(f);
  envTop = rv(f); envHorizon = rv(f); envBottom = rv(f);
  ntex = ri(f); texs = calloc(ntex + 1, sizeof(Tex));
  for (int i = 0; i < ntex; i++) {
    Tex *t = &texs[i];
    t->kind = ri(f); t->w = ri(f); t->h = ri(f);
    for (int k = 0; k < 12; k++) t->p[k] = rf(f);
    if (t->kind == T_IMAGE || t->kind == T_PAPER || t->kind == T_PLANAR) {
      if (t->w > 0) { t->px = malloc((size_t)t->w * t->h * 4); if (fread(t->px, 1, (size_t)t->w * t->h * 4, f) != (size_t)t->w * t->h * 4) { fprintf(stderr, "short texture\n"); exit(1); } }
    }
  }
  nmat = ri(f); mats = calloc(nmat, sizeof(Mat));
  for (int i = 0; i < nmat; i++) {
    Mat *m = &mats[i];
    m->type = ri(f); m->albedo = rv(f); m->rough = rf(f); m->ior = rf(f); m->absorb = rv(f); m->emit = rv(f);
    m->tex = ri(f); m->bump = ri(f); m->bumpScale = rf(f); m->coat = rf(f); m->trans = rf(f); m->flags = ri(f);
    m->shadowTint = rv(f);
    for (int k = 0; k < 8; k++) m->p[k] = rf(f);
  }
  ntri = ri(f); tris = malloc(sizeof(Tri) * ntri); info = malloc(sizeof(TriInfo) * ntri);
  for (int i = 0; i < ntri; i++) {
    V p0 = rv(f), p1 = rv(f), p2 = rv(f);
    tris[i].p0 = p0; tris[i].e1 = sub(p1, p0); tris[i].e2 = sub(p2, p0);
    info[i].n0 = rv(f); info[i].n1 = rv(f); info[i].n2 = rv(f);
    for (int k = 0; k < 6; k++) info[i].uv[k] = rf(f);
    info[i].mat = ri(f);
  }
  nquad = ri(f); quads = calloc(nquad + 1, sizeof(Quad));
  for (int i = 0; i < nquad; i++) {
    Quad *q = &quads[i];
    q->c = rv(f); q->a = rv(f); q->b = rv(f); q->e = rv(f); q->visible = ri(f);
    q->gobo = ri(f); if (q->gobo) { q->gc = rv(f); q->gu = rv(f); q->gv = rv(f); q->bar = rf(f); }
    V n = cross(q->a, q->b); q->area = len(n); q->n = norm(n);
  }
  nsph = ri(f); sphs = calloc(nsph + 1, sizeof(Sph));
  for (int i = 0; i < nsph; i++) { sphs[i].c = rv(f); sphs[i].r = rf(f); sphs[i].e = rv(f); }
  fclose(f);
  // lights are picked in proportion to their power
  nlights = nquad + nsph;
  float acc = 0;
  for (int i = 0; i < nlights; i++) {
    float w = i < nquad ? lum(quads[i].e) * quads[i].area : lum(sphs[i - nquad].e) * PI * sphs[i - nquad].r * sphs[i - nquad].r * 4;
    acc += fmaxf(w, 1e-6f);
    lightCdf[i] = acc;
  }
  lightTotal = acc;
}

// ---------- BVH (binned SAH) ----------
static void bounds(int start, int count, float *mn, float *mx, int centroid) {
  for (int k = 0; k < 3; k++) { mn[k] = 1e30f; mx[k] = -1e30f; }
  for (int i = start; i < start + count; i++) {
    Tri *t = &tris[tidx[i]];
    V p[3] = { t->p0, add(t->p0, t->e1), add(t->p0, t->e2) };
    if (centroid) { V c = mul(add(add(p[0], p[1]), p[2]), 1.f / 3); p[0] = p[1] = p[2] = c; }
    for (int j = 0; j < 3; j++) {
      float q[3] = { p[j].x, p[j].y, p[j].z };
      for (int k = 0; k < 3; k++) { mn[k] = fminf(mn[k], q[k]); mx[k] = fmaxf(mx[k], q[k]); }
    }
  }
}
static float area3(const float *mn, const float *mx) {
  float d0 = mx[0] - mn[0], d1 = mx[1] - mn[1], d2 = mx[2] - mn[2];
  return d0 < 0 ? 0 : 2 * (d0 * d1 + d1 * d2 + d2 * d0);
}
static void build(int ni, int start, int count) {
  Node *n = &nodes[ni];
  bounds(start, count, n->mn, n->mx, 0);
  n->start = start; n->count = count; n->left = -1;
  if (count <= 4) return;
  float cmn[3], cmx[3];
  bounds(start, count, cmn, cmx, 1);
  int bestAxis = -1, bestSplit = 0; float bestCost = 1e30f;
  enum { B = 16 };
  for (int axis = 0; axis < 3; axis++) {
    float lo = cmn[axis], hi = cmx[axis];
    if (hi - lo < 1e-7f) continue;
    int cnt[B] = { 0 }; float bmn[B][3], bmx[B][3];
    for (int b = 0; b < B; b++) for (int k = 0; k < 3; k++) { bmn[b][k] = 1e30f; bmx[b][k] = -1e30f; }
    for (int i = start; i < start + count; i++) {
      Tri *t = &tris[tidx[i]];
      V p1 = add(t->p0, t->e1), p2 = add(t->p0, t->e2);
      float c = ((&t->p0.x)[axis] + (&p1.x)[axis] + (&p2.x)[axis]) / 3;
      int b = (int)((c - lo) / (hi - lo) * B); if (b >= B) b = B - 1; if (b < 0) b = 0;
      cnt[b]++;
      V p[3] = { t->p0, p1, p2 };
      for (int j = 0; j < 3; j++) { float q[3] = { p[j].x, p[j].y, p[j].z }; for (int k = 0; k < 3; k++) { bmn[b][k] = fminf(bmn[b][k], q[k]); bmx[b][k] = fmaxf(bmx[b][k], q[k]); } }
    }
    for (int s = 1; s < B; s++) {
      float lmn[3] = { 1e30f, 1e30f, 1e30f }, lmx[3] = { -1e30f, -1e30f, -1e30f }, rmn[3] = { 1e30f, 1e30f, 1e30f }, rmx[3] = { -1e30f, -1e30f, -1e30f };
      int lc = 0, rc = 0;
      for (int b = 0; b < s; b++) { lc += cnt[b]; for (int k = 0; k < 3; k++) { lmn[k] = fminf(lmn[k], bmn[b][k]); lmx[k] = fmaxf(lmx[k], bmx[b][k]); } }
      for (int b = s; b < B; b++) { rc += cnt[b]; for (int k = 0; k < 3; k++) { rmn[k] = fminf(rmn[k], bmn[b][k]); rmx[k] = fmaxf(rmx[k], bmx[b][k]); } }
      if (!lc || !rc) continue;
      float cost = lc * area3(lmn, lmx) + rc * area3(rmn, rmx);
      if (cost < bestCost) { bestCost = cost; bestAxis = axis; bestSplit = s; }
    }
  }
  if (bestAxis < 0 || bestCost >= count * area3(n->mn, n->mx)) { if (count <= 12) return; }
  int mid;
  if (bestAxis < 0) { mid = start + count / 2; }
  else {
    float lo = cmn[bestAxis], hi = cmx[bestAxis];
    int i = start, j = start + count - 1;
    while (i <= j) {
      Tri *t = &tris[tidx[i]];
      V p1 = add(t->p0, t->e1), p2 = add(t->p0, t->e2);
      float c = ((&t->p0.x)[bestAxis] + (&p1.x)[bestAxis] + (&p2.x)[bestAxis]) / 3;
      int b = (int)((c - lo) / (hi - lo) * B); if (b >= B) b = B - 1;
      if (b < bestSplit) i++; else { int tmp = tidx[i]; tidx[i] = tidx[j]; tidx[j] = tmp; j--; }
    }
    mid = i;
    if (mid == start || mid == start + count) mid = start + count / 2;
  }
  int l = nnodes; nnodes += 2;
  n = &nodes[ni];
  n->left = l; n->count = 0;
  build(l, start, mid - start);
  build(l + 1, mid, start + count - mid);
}

typedef struct { float t, u, v; int tri; } Hit;
static inline int boxHit(const Node *n, V o, V inv, float tmax) {
  float t0 = 0, t1 = tmax;
  float os[3] = { o.x, o.y, o.z }, is[3] = { inv.x, inv.y, inv.z };
  for (int k = 0; k < 3; k++) {
    float a = (n->mn[k] - os[k]) * is[k], b = (n->mx[k] - os[k]) * is[k];
    if (a > b) { float t = a; a = b; b = t; }
    t0 = a > t0 ? a : t0; t1 = b < t1 ? b : t1;
    if (t0 > t1) return 0;
  }
  return 1;
}
static int intersect(V o, V d, float tmax, Hit *h) {
  V inv = v3(1 / d.x, 1 / d.y, 1 / d.z);
  int stack[64], sp = 0; stack[sp++] = 0;
  h->t = tmax; h->tri = -1;
  while (sp) {
    const Node *n = &nodes[stack[--sp]];
    if (!boxHit(n, o, inv, h->t)) continue;
    if (n->count) {
      for (int i = n->start; i < n->start + n->count; i++) {
        const Tri *t = &tris[tidx[i]];
        V pv = cross(d, t->e2); float det = dot(t->e1, pv);
        if (fabsf(det) < 1e-12f) continue;
        float id = 1 / det; V tv = sub(o, t->p0);
        float u = dot(tv, pv) * id; if (u < 0 || u > 1) continue;
        V qv = cross(tv, t->e1); float v = dot(d, qv) * id; if (v < 0 || u + v > 1) continue;
        float tt = dot(t->e2, qv) * id;
        if (tt > 1e-4f && tt < h->t) { h->t = tt; h->u = u; h->v = v; h->tri = tidx[i]; }
      }
    } else {
      stack[sp++] = n->left; stack[sp++] = n->left + 1;
    }
  }
  return h->tri >= 0;
}
static float hitQuad(const Quad *q, V o, V d) {
  float dn = dot(d, q->n);
  if (fabsf(dn) < 1e-8f) return -1;
  float t = dot(sub(q->c, o), q->n) / dn;
  if (t < 1e-4f) return -1;
  V p = sub(add(o, mul(d, t)), q->c);
  float aa = dot(q->a, q->a), bb = dot(q->b, q->b);
  float u = dot(p, q->a) / aa, v = dot(p, q->b) / bb;
  return (u >= 0 && u <= 1 && v >= 0 && v <= 1) ? t : -1;
}

// ---------- Noise and textures ----------
static inline float hash3(int x, int y, int z) {
  uint32_t h = (uint32_t)x * 374761393u + (uint32_t)y * 668265263u + (uint32_t)z * 2147483647u;
  h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16;
  return (h & 0xffffff) / 16777216.0f;
}
static float vnoise(V p) {
  int x = (int)floorf(p.x), y = (int)floorf(p.y), z = (int)floorf(p.z);
  float fx = p.x - x, fy = p.y - y, fz = p.z - z;
  float ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  float a = hash3(x, y, z), b = hash3(x + 1, y, z), c = hash3(x, y + 1, z), d = hash3(x + 1, y + 1, z);
  float e = hash3(x, y, z + 1), f = hash3(x + 1, y, z + 1), g = hash3(x, y + 1, z + 1), h = hash3(x + 1, y + 1, z + 1);
  float k0 = a + (b - a) * ux, k1 = c + (d - c) * ux, k2 = e + (f - e) * ux, k3 = g + (h - g) * ux;
  float l0 = k0 + (k1 - k0) * uy, l1 = k2 + (k3 - k2) * uy;
  return l0 + (l1 - l0) * uz;
}
static float fbm(V p, int oct) {
  float s = 0, a = 0.5f;
  for (int i = 0; i < oct; i++) { s += a * vnoise(p); p = mul(p, 2.03f); a *= 0.5f; }
  return s;
}
static inline V srgb2lin(unsigned char *c) {
  V r = v3(c[0] / 255.f, c[1] / 255.f, c[2] / 255.f);
  r.x = r.x <= 0.04045f ? r.x / 12.92f : powf((r.x + 0.055f) / 1.055f, 2.4f);
  r.y = r.y <= 0.04045f ? r.y / 12.92f : powf((r.y + 0.055f) / 1.055f, 2.4f);
  r.z = r.z <= 0.04045f ? r.z / 12.92f : powf((r.z + 0.055f) / 1.055f, 2.4f);
  return r;
}
// image lookup (bilinear, clamped); alpha in *a
static V image(const Tex *t, float u, float v, float *a) {
  if (!t->px) { if (a) *a = 0; return v3(1, 1, 1); }
  float x = clampf(u, 0, 1) * (t->w - 1), y = clampf(1 - v, 0, 1) * (t->h - 1);
  int x0 = (int)x, y0 = (int)y, x1 = x0 + 1 < t->w ? x0 + 1 : x0, y1 = y0 + 1 < t->h ? y0 + 1 : y0;
  float fx = x - x0, fy = y - y0;
  unsigned char *p00 = t->px + ((size_t)y0 * t->w + x0) * 4, *p10 = t->px + ((size_t)y0 * t->w + x1) * 4;
  unsigned char *p01 = t->px + ((size_t)y1 * t->w + x0) * 4, *p11 = t->px + ((size_t)y1 * t->w + x1) * 4;
  V c = add(add(mul(srgb2lin(p00), (1 - fx) * (1 - fy)), mul(srgb2lin(p10), fx * (1 - fy))), add(mul(srgb2lin(p01), (1 - fx) * fy), mul(srgb2lin(p11), fx * fy)));
  if (a) *a = ((p00[3] * (1 - fx) + p10[3] * fx) * (1 - fy) + (p01[3] * (1 - fx) + p11[3] * fx) * fy) / 255.f;
  return c;
}
// linen: threads along x and z (the cloth's flat directions), slubs, and a little colour drift
static float linenH(const Tex *t, V p) {
  float f = t->p[3];
  float wu = fabsf(sinf(p.x * f * PI)), wv = fabsf(sinf(p.z * f * PI));
  float slubU = fbm(v3(p.x * 0.6f, p.z * f * 0.5f, 3.1f), 3), slubV = fbm(v3(p.z * 0.6f, p.x * f * 0.5f, 7.7f), 3);
  float over = (fmodf(floorf(p.x * f) + floorf(p.z * f), 2.f) < 1) ? 1 : 0;
  return 0.5f * (wu * (0.7f + 0.6f * slubU)) * (0.6f + 0.4f * over) + 0.5f * (wv * (0.7f + 0.6f * slubV)) * (1.0f - 0.4f * over);
}
static float woodRing(const Tex *t, V p, float *plank) {
  // planks run along x, t->p[6] wide; rings across them
  float w = t->p[6] > 0 ? t->p[6] : 1e9f;
  float pk = floorf(p.z / w);
  if (plank) *plank = pk;
  V q = v3(p.x * 0.05f + pk * 13.1f, p.y * 1.0f, (p.z - pk * w) * 1.0f + pk * 7.3f);
  float r = q.z * t->p[7] + q.y * t->p[7] * 0.6f + fbm(v3(q.x * 2.f, q.y * 3.f, q.z * 3.f), 4) * 2.2f;
  return fractf(r);
}
static V texColor(int ti, V p, const float *uv, float *alpha) {
  if (alpha) *alpha = 1;
  if (ti < 0) return v3(1, 1, 1);
  const Tex *t = &texs[ti];
  V a = v3(t->p[0], t->p[1], t->p[2]);
  switch (t->kind) {
  case T_IMAGE: return image(t, uv[0], uv[1], alpha);
  case T_PAPER: {
    float fib = fbm(v3(p.x * 9, p.y * 9, p.z * 9), 3);
    V c = t->px ? image(t, uv[0], uv[1], alpha) : a;
    return mul(c, 0.94f + 0.08f * fib);
  }
  case T_LINEN: {
    float h = linenH(t, p);
    float drift = fbm(v3(p.x * 0.08f, p.y * 0.08f, p.z * 0.08f), 3);
    V b = v3(t->p[4], t->p[5], t->p[6]);
    return mul(lerpv(a, b, clampf(drift * 1.4f - 0.2f, 0, 1)), 0.82f + 0.26f * h);
  }
  case T_WOOD: {
    float plank;
    float r = woodRing(t, p, &plank);
    V dark = v3(t->p[3], t->p[4], t->p[5]);
    float grain = fbm(v3(p.x * 0.4f, p.y * 40.f, p.z * 40.f), 3);
    float ring = smoothf(0.0f, 0.18f, r) * (1 - smoothf(0.5f, 1.0f, r));
    V c = lerpv(a, dark, 0.55f * ring + 0.35f * grain);
    float tint = 0.88f + 0.24f * hash3((int)plank, 3, 5);
    return mul(c, tint);
  }
  case T_PLASTER: {
    float n = fbm(mul(p, t->p[3]), 5), m = fbm(mul(p, t->p[3] * 7), 3);
    return mul(a, 0.9f + 0.12f * n + 0.04f * m);
  }
  case T_SPECKLE: {
    V s = v3(t->p[3], t->p[4], t->p[5]);
    V q = mul(p, t->p[6]);
    float d = vnoise(q) * vnoise(mul(q, 1.7f));
    float spot = smoothf(t->p[7], t->p[7] + 0.03f, d);
    float var = fbm(mul(p, 0.7f), 3);
    return lerpv(mul(a, 0.92f + 0.14f * var), s, spot);
  }
  case T_WAX: {
    float n = fbm(mul(p, t->p[3]), 4);
    return mul(a, 0.95f + 0.07f * n);
  }
  case T_MARBLE: {
    // white marble: grey veins wandering through it, finer ones off them, a faint cloudiness
    V q = mul(p, t->p[6]);
    float tu = fbm(q, 5) * 3.2f;
    float v1 = 1 - fabsf(sinf(q.x * 0.55f + q.z * 0.3f + tu));
    float v2 = 1 - fabsf(sinf(q.z * 1.3f - q.x * 0.4f + fbm(mul(q, 2.1f), 4) * 4.0f));
    float vein = clampf(powf(v1, 9) * 0.9f + powf(v2, 22) * 0.45f, 0, 1);
    V b = v3(t->p[3], t->p[4], t->p[5]);
    return lerpv(mul(a, 0.95f + 0.07f * fbm(mul(q, 3.0f), 3)), b, vein);
  }
  case T_PLANAR: {
    // a picture laid flat from above: x across, z from its far edge (p0, p2) over p1 by p3 centimetres
    float al;
    V c = image(t, (p.x - t->p[0]) / t->p[1], 1 - (p.z - t->p[2]) / t->p[3], &al);
    return c;
  }
  case T_FLAME: return v3(1, 1, 1);
  }
  return v3(1, 1, 1);
}
static float texHeight(int ti, V p) {
  const Tex *t = &texs[ti];
  switch (t->kind) {
  case T_LINEN: return linenH(t, p);
  case T_WOOD: {
    float plank; float r = woodRing(t, p, &plank);
    float w = t->p[6] > 0 ? t->p[6] : 1e9f;
    float edge = fabsf(fractf(p.z / w) - 0.5f) * 2;
    return 0.15f * fbm(v3(p.x * 0.4f, p.y * 40.f, p.z * 40.f), 2) + 0.05f * r - 1.5f * smoothf(0.975f, 1.0f, edge);
  }
  case T_PLASTER: return fbm(mul(p, t->p[3] * 5), 4);
  case T_PAPER: return fbm(v3(p.x * 14, p.y * 14, p.z * 14), 3);
  case T_SPECKLE: return 0.3f * fbm(mul(p, 3.f), 3);
  case T_WAX: return fbm(mul(p, t->p[3] * 2.f), 3);
  }
  return 0;
}
// flame colour by height (uv v from 0 at the base to 1 at the tip) and across (u)
static V flameColor(const Mat *m, float v) {
  V blue = v3(0.25f, 0.4f, 1.0f), core = v3(1.0f, 0.86f, 0.58f), outer = v3(1.0f, 0.55f, 0.18f);
  V c;
  if (v < 0.12f) c = lerpv(mul(blue, 0.35f), mul(core, 0.6f), smoothf(0.0f, 0.12f, v));
  else if (v < 0.55f) c = core;
  else c = lerpv(core, mul(outer, 0.7f), smoothf(0.55f, 1.0f, v));
  return mul(c, (1 - smoothf(0.82f, 1.0f, v) * 0.85f));
}

// ---------- Microfacet helpers ----------
static inline float D_ggx(float nh, float a2) { float d = nh * nh * (a2 - 1) + 1; return a2 / (PI * d * d + 1e-12f); }
static inline float G1(float nv, float a2) { return 2 * nv / (nv + sqrtf(a2 + (1 - a2) * nv * nv) + 1e-12f); }
static inline float schlick(float c, float f0) { float m = 1 - clampf(c, 0, 1); float m2 = m * m; return f0 + (1 - f0) * m2 * m2 * m; }
static inline V schlickV(float c, V f0) { float m = 1 - clampf(c, 0, 1); float m5 = m * m * m * m * m; return add(f0, mul(sub(v3(1, 1, 1), f0), m5)); }
static V sampleVNDF(V wo, float a, float u1, float u2) {
  V vh = norm(v3(a * wo.x, a * wo.y, wo.z));
  float lensq = vh.x * vh.x + vh.y * vh.y;
  V t1 = lensq > 1e-12f ? mul(v3(-vh.y, vh.x, 0), 1 / sqrtf(lensq)) : v3(1, 0, 0);
  V t2 = cross(vh, t1);
  float r = sqrtf(u1), phi = 2 * PI * u2;
  float p1 = r * cosf(phi), p2 = r * sinf(phi);
  float s = 0.5f * (1 + vh.z);
  p2 = (1 - s) * sqrtf(fmaxf(0, 1 - p1 * p1)) + s * p2;
  V nh = add(add(mul(t1, p1), mul(t2, p2)), mul(vh, sqrtf(fmaxf(0, 1 - p1 * p1 - p2 * p2))));
  return norm(v3(a * nh.x, a * nh.y, fmaxf(1e-6f, nh.z)));
}
static inline void frame(V n, V *t, V *b) {
  float s = n.z >= 0 ? 1.f : -1.f, a = -1 / (s + n.z), bb = n.x * n.y * a;
  *t = v3(1 + s * n.x * n.x * a, s * bb, -s * n.x);
  *b = v3(bb, s + n.y * n.y * a, -n.y);
}
static inline V toLocal(V d, V t, V b, V n) { return v3(dot(d, t), dot(d, b), dot(d, n)); }
static inline V toWorld(V d, V t, V b, V n) { return add(add(mul(t, d.x), mul(b, d.y)), mul(n, d.z)); }

typedef struct { V albedo; float rough; const Mat *m; } Surf;
// BSDF value (times nothing: the cosine is applied by the caller) for local directions, and its pdf
static V evalBSDF(const Surf *s, V wo, V wi, float *pdf) {
  const Mat *m = s->m;
  *pdf = 0;
  if (m->type == DIFFUSE) {
    if (wi.z <= 0) {
      if (m->trans > 0 && wi.z < 0) { *pdf = m->trans * -wi.z / PI; return mul(s->albedo, m->trans / PI); }
      return v3(0, 0, 0);
    }
    *pdf = (1 - m->trans) * wi.z / PI;
    return mul(s->albedo, (1 - m->trans) / PI);
  }
  if (wo.z <= 0) return v3(0, 0, 0);
  float a = fmaxf(s->rough * s->rough, 1e-4f), a2 = a * a;
  if (m->type == COATED) {
    float f0 = 0.04f;
    float ps = clampf(schlick(wo.z, f0) * 3.f * m->coat + 0.05f * m->coat, 0.02f, 0.7f);
    if (wi.z <= 0) {
      if (m->trans > 0) { *pdf = (1 - ps) * m->trans * -wi.z / PI; return mul(s->albedo, m->trans * (1 - schlick(wo.z, f0)) / PI); }
      return v3(0, 0, 0);
    }
    V h = norm(add(wo, wi));
    float D = D_ggx(h.z, a2), g1o = G1(wo.z, a2), g1i = G1(wi.z, a2);
    float F = schlick(dot(wo, h), f0);
    float spec = m->coat * D * g1o * g1i * F / (4 * wo.z * wi.z);
    V diff = mul(s->albedo, (1 - m->trans) * (1 - schlick(wo.z, f0)) * (1 - schlick(wi.z, f0)) / PI);
    float pdfSpec = g1o * D / (4 * wo.z);
    *pdf = ps * pdfSpec + (1 - ps) * (1 - m->trans) * wi.z / PI;
    return add(diff, v3(spec, spec, spec));
  }
  if (m->type == METAL) {
    if (wi.z <= 0) return v3(0, 0, 0);
    V h = norm(add(wo, wi));
    float D = D_ggx(h.z, a2), g1o = G1(wo.z, a2), g1i = G1(wi.z, a2);
    V F = schlickV(dot(wo, h), s->albedo);
    *pdf = g1o * D / (4 * wo.z);
    return mul(F, D * g1o * g1i / (4 * wo.z * wi.z));
  }
  return v3(0, 0, 0);
}
static int sampleBSDF(const Surf *s, V wo, Rng *r, V *wi) {
  const Mat *m = s->m;
  float u1 = rnd(r), u2 = rnd(r);
  float a = fmaxf(s->rough * s->rough, 1e-4f);
  if (m->type == DIFFUSE || m->type == COATED) {
    float ps = m->type == COATED ? clampf(schlick(wo.z, 0.04f) * 3.f * m->coat + 0.05f * m->coat, 0.02f, 0.7f) : 0;
    if (m->type == COATED && rnd(r) < ps) {
      if (wo.z <= 0) return 0;
      V h = sampleVNDF(wo, a, u1, u2);
      *wi = sub(mul(h, 2 * dot(wo, h)), wo);
      return wi->z > 0;
    }
    float rr = sqrtf(u1), phi = 2 * PI * u2;
    V d = v3(rr * cosf(phi), rr * sinf(phi), sqrtf(fmaxf(0, 1 - u1)));
    if (m->trans > 0 && rnd(r) < m->trans) d.z = -d.z;
    *wi = d;
    return 1;
  }
  if (m->type == METAL) {
    if (wo.z <= 0) return 0;
    V h = sampleVNDF(wo, a, u1, u2);
    *wi = sub(mul(h, 2 * dot(wo, h)), wo);
    return wi->z > 0;
  }
  return 0;
}

// ---------- Light ----------
// what a shadow ray lets through between two points: glass passes its tint, flames and NOSHADOW pass
static V transmit(V o, V d, float dist) {
  V T = v3(1, 1, 1);
  for (int k = 0; k < 16; k++) {
    Hit h;
    if (!intersect(o, d, dist, &h)) return T;
    const Mat *m = &mats[info[h.tri].mat];
    if (m->flags & F_NOSHADOW || m->type == PASS) { }
    else if (m->type == GLASS && (m->flags & F_THIN)) T = vmul(T, m->shadowTint);
    else return v3(0, 0, 0);
    o = add(o, mul(d, h.t + 1e-3f)); dist -= h.t + 1e-3f;
    if (dist <= 0) return T;
  }
  return T;
}
static V direct(V p, V ns, V ng, const Surf *s, V wo, V t, V b, Rng *r) {
  if (!nlights) return v3(0, 0, 0);
  float x = rnd(r) * lightTotal;
  int li = 0; while (li < nlights - 1 && lightCdf[li] < x) li++;
  float pl = (lightCdf[li] - (li ? lightCdf[li - 1] : 0)) / lightTotal;
  V wi, E; float pdfW, dist;
  if (li < nquad) {
    const Quad *q = &quads[li];
    V y = add(q->c, add(mul(q->a, rnd(r)), mul(q->b, rnd(r))));
    V d = sub(y, p); float d2 = dot(d, d); dist = sqrtf(d2); wi = mul(d, 1 / dist);
    float cl = -dot(wi, q->n);
    if (cl <= 0) return v3(0, 0, 0);
    pdfW = d2 / (cl * q->area); E = q->e;
    if (q->gobo) {
      V gn = norm(cross(q->gu, q->gv));
      float dn = dot(wi, gn);
      if (fabsf(dn) < 1e-6f) return v3(0, 0, 0);
      float tg = dot(sub(q->gc, p), gn) / dn;
      if (tg <= 0 || tg >= dist) return v3(0, 0, 0);
      V hp = sub(add(p, mul(wi, tg)), q->gc);
      float gu2 = dot(q->gu, q->gu), gv2 = dot(q->gv, q->gv);
      float u = dot(hp, q->gu) / gu2, v = dot(hp, q->gv) / gv2;
      float bu = q->bar / sqrtf(gu2), bv = q->bar / sqrtf(gv2);
      if (fabsf(u) > 1 - bu || fabsf(v) > 1 - bv || fabsf(u) < bu * 0.5f || fabsf(v) < bv * 0.5f) return v3(0, 0, 0);
    }
  } else {
    const Sph *sp = &sphs[li - nquad];
    V d = sub(sp->c, p); float d2 = dot(d, d), dd = sqrtf(d2);
    if (dd <= sp->r) return v3(0, 0, 0);
    float cmax = sqrtf(fmaxf(0, 1 - sp->r * sp->r / d2));
    float u1 = rnd(r), u2 = rnd(r);
    float ct = 1 - u1 * (1 - cmax), st = sqrtf(fmaxf(0, 1 - ct * ct)), ph = 2 * PI * u2;
    V w = mul(d, 1 / dd), tt, bb; frame(w, &tt, &bb);
    wi = toWorld(v3(st * cosf(ph), st * sinf(ph), ct), tt, bb, w);
    pdfW = 1 / (2 * PI * (1 - cmax) + 1e-12f); E = sp->e;
    dist = dd * ct - sqrtf(fmaxf(0, sp->r * sp->r - d2 * st * st));
  }
  V wil = toLocal(wi, t, b, ns);
  float pdfB;
  V f = evalBSDF(s, wo, wil, &pdfB);
  if (maxc(f) <= 0) return v3(0, 0, 0);
  float side = dot(wi, ng);
  V off = mul(ng, side >= 0 ? 2e-3f : -2e-3f);
  V T = transmit(add(p, off), wi, dist - 4e-3f);
  if (maxc(T) <= 0) return v3(0, 0, 0);
  return mul(vmul(vmul(f, E), T), fabsf(wil.z) / (pdfW * pl));
}
static V env(V d) {
  return d.y >= 0 ? lerpv(envHorizon, envTop, powf(d.y, 0.6f)) : lerpv(envHorizon, envBottom, powf(-d.y, 0.6f));
}

// ---------- Path ----------
static V trace(V o, V d, Rng *r) {
  V L = v3(0, 0, 0), T = v3(1, 1, 1), medium = v3(0, 0, 0);
  int allSpecular = 1, passes = 0;
  for (int depth = 0; depth < cam.maxDepth; ) {
    Hit h; int got = intersect(o, d, 1e9f, &h);
    // area lights you can see (a window, a soft box), if nearer
    int qi = -1; float qt = got ? h.t : 1e9f;
    for (int i = 0; i < nquad; i++) if (quads[i].visible) { float t = hitQuad(&quads[i], o, d); if (t > 0 && t < qt) { qt = t; qi = i; } }
    if (maxc(medium) > 0) T = vmul(T, vexp(mul(medium, -(qi >= 0 ? qt : got ? h.t : 0))));
    if (qi >= 0) {
      if (allSpecular && dot(d, quads[qi].n) < 0) L = add(L, vmul(T, quads[qi].e));
      break;
    }
    if (!got) { L = add(L, vmul(T, env(d))); break; }
    const TriInfo *ti = &info[h.tri];
    const Mat *m = &mats[ti->mat];
    float w = 1 - h.u - h.v;
    V p = add(o, mul(d, h.t));
    V ng = norm(cross(tris[h.tri].e1, tris[h.tri].e2));
    V ns = norm(add(add(mul(ti->n0, w), mul(ti->n1, h.u)), mul(ti->n2, h.v)));
    if (dot(ng, ns) < 0) ng = mul(ng, -1);
    float uv[2] = { ti->uv[0] * w + ti->uv[2] * h.u + ti->uv[4] * h.v, ti->uv[1] * w + ti->uv[3] * h.u + ti->uv[5] * h.v };
    if ((m->flags & F_NOCAM) && depth == 0) {
      o = add(p, mul(d, 1e-3f));
      if (++passes > 8) break;
      continue;
    }
    if (m->type == PASS) {
      // a soft flame shell: glows when seen directly, otherwise not there
      if (allSpecular) { float edge = powf(fabsf(dot(d, ns)), 0.8f); L = add(L, vmul(T, mul(vmul(m->emit, flameColor(m, uv[1])), edge))); }
      o = add(p, mul(d, 1e-3f));
      if (++passes > 8) break;
      continue;
    }
    if (m->type == EMISSIVE) {
      if (allSpecular) L = add(L, vmul(T, m->tex >= 0 && texs[m->tex].kind == T_FLAME ? vmul(m->emit, flameColor(m, uv[1])) : m->emit));
      break;
    }
    if (m->type == GLASS) {
      int entering = dot(d, ng) < 0;
      V n = entering ? ns : mul(ns, -1);
      float eta = entering ? 1 / m->ior : m->ior;
      float ci = -dot(d, n); if (ci < 0) { n = mul(n, -1); ci = -ci; }
      float s2 = eta * eta * (1 - ci * ci);
      float F = 1;
      if (s2 < 1) {
        float ct = sqrtf(1 - s2);
        float rs = (eta * ci - ct) / (eta * ci + ct), rp = (ci - eta * ct) / (ci + eta * ct);
        F = 0.5f * (rs * rs + rp * rp);
      }
      if (rnd(r) < F) {
        d = norm(add(d, mul(n, 2 * ci)));
        o = add(p, mul(ng, entering ? 1e-3f : -1e-3f));
      } else {
        float ct = sqrtf(fmaxf(0, 1 - s2));
        d = norm(add(mul(d, eta), mul(n, eta * ci - ct)));
        o = add(p, mul(ng, entering ? -1e-3f : 1e-3f));
        medium = entering ? m->absorb : v3(0, 0, 0);
      }
      depth++;
      continue;
    }
    // an opaque surface
    Surf s; s.m = m; s.rough = m->rough;
    float alpha;
    s.albedo = vmul(m->albedo, texColor(m->tex, p, uv, &alpha));
    if (m->bump >= 0 && m->bumpScale != 0) {
      const float e = 0.004f;
      float h0 = texHeight(m->bump, p);
      V g = v3(texHeight(m->bump, add(p, v3(e, 0, 0))) - h0, texHeight(m->bump, add(p, v3(0, e, 0))) - h0, texHeight(m->bump, add(p, v3(0, 0, e))) - h0);
      g = mul(g, m->bumpScale / e);
      g = sub(g, mul(ns, dot(g, ns)));
      ns = norm(sub(ns, g));
    }
    if (dot(d, ns) > 0) { ns = mul(ns, -1); if (dot(d, ng) > 0) ng = mul(ng, -1); }
    if (m->flags & F_GLOW) {
      // the warm glow of wax lit from inside, round the flame
      V c = v3(m->p[0], m->p[1], m->p[2]);
      float dd = len(sub(p, c));
      L = add(L, vmul(T, mul(m->emit, m->p[4] * expf(-dd * dd / (m->p[3] * m->p[3])))));
    }
    if (lum(m->emit) > 0 && !(m->flags & F_GLOW)) { if (allSpecular) L = add(L, vmul(T, m->emit)); }
    V t, b; frame(ns, &t, &b);
    V wo = toLocal(mul(d, -1), t, b, ns);
    V Ld = direct(p, ns, ng, &s, wo, t, b, r);
    if (depth > 0) { float l = maxc(Ld); if (l > post.clampInd) Ld = mul(Ld, post.clampInd / l); }
    L = add(L, vmul(T, Ld));
    V wil;
    if (!sampleBSDF(&s, wo, r, &wil)) break;
    float pdf; V f = evalBSDF(&s, wo, wil, &pdf);
    if (pdf <= 1e-8f || maxc(f) <= 0) break;
    T = vmul(T, mul(f, fabsf(wil.z) / pdf));
    V nd = toWorld(wil, t, b, ns);
    o = add(p, mul(ng, dot(nd, ng) >= 0 ? 2e-3f : -2e-3f));
    d = nd;
    allSpecular = 0;
    depth++;
    if (depth > 3) { float q = clampf(maxc(T), 0.05f, 0.95f); if (rnd(r) > q) break; T = mul(T, 1 / q); }
    if (depth > 1) { float l = maxc(T); if (l > post.clampInd * 4) T = mul(T, post.clampInd * 4 / l); }
  }
  return L;
}

// ---------- Finishing ----------
static void boxBlur(float *src, float *dst, int w, int h, int r, int horiz) {
  for (int line = 0; line < (horiz ? h : w); line++) {
    int n = horiz ? w : h;
    float acc[3] = { 0, 0, 0 };
    for (int i = -r; i <= r; i++) { int k = i < 0 ? 0 : i >= n ? n - 1 : i; float *px = horiz ? &src[((size_t)line * w + k) * 3] : &src[((size_t)k * w + line) * 3]; acc[0] += px[0]; acc[1] += px[1]; acc[2] += px[2]; }
    for (int i = 0; i < n; i++) {
      float *o = horiz ? &dst[((size_t)line * w + i) * 3] : &dst[((size_t)i * w + line) * 3];
      o[0] = acc[0] / (2 * r + 1); o[1] = acc[1] / (2 * r + 1); o[2] = acc[2] / (2 * r + 1);
      int add_ = i + r + 1 >= n ? n - 1 : i + r + 1, rem = i - r < 0 ? 0 : i - r;
      float *pa = horiz ? &src[((size_t)line * w + add_) * 3] : &src[((size_t)add_ * w + line) * 3];
      float *pr = horiz ? &src[((size_t)line * w + rem) * 3] : &src[((size_t)rem * w + line) * 3];
      acc[0] += pa[0] - pr[0]; acc[1] += pa[1] - pr[1]; acc[2] += pa[2] - pr[2];
    }
  }
}
static void gaussian(float *img, int w, int h, int r) {
  float *tmp = malloc(sizeof(float) * w * h * 3);
  for (int k = 0; k < 3; k++) { boxBlur(img, tmp, w, h, r, 1); boxBlur(tmp, img, w, h, r, 0); }
  free(tmp);
}
static inline float aces(float x) { return clampf((x * (2.51f * x + 0.03f)) / (x * (2.43f * x + 0.59f) + 0.14f), 0, 1); }
static inline float toSrgb(float x) { return x <= 0.0031308f ? 12.92f * x : 1.055f * powf(x, 1 / 2.4f) - 0.055f; }

int main(int argc, char **argv) {
  if (argc < 3) { fprintf(stderr, "usage: pt scene.bin out.ppm [spp] [scale]\n"); return 1; }
  load(argv[1]);
  if (argc > 3) cam.spp = atoi(argv[3]);
  if (argc > 4) { float s = atof(argv[4]); cam.w = (int)(cam.w * s); cam.h = (int)(cam.h * s); }
  tidx = malloc(sizeof(int) * ntri);
  for (int i = 0; i < ntri; i++) tidx[i] = i;
  nodes = malloc(sizeof(Node) * (2 * ntri + 1)); nnodes = 1;
  double t0 = omp_get_wtime();
  build(0, 0, ntri);
  fprintf(stderr, "%d triangles, %d nodes, BVH %.2fs, %dx%d at %d spp\n", ntri, nnodes, omp_get_wtime() - t0, cam.w, cam.h, cam.spp);
  int W = cam.w, H = cam.h;
  float *img = calloc((size_t)W * H * 3, sizeof(float));
  // PT_RAW=file.f32: skip tracing and only develop an earlier raw render; PT_ADD=file.f32 (times PT_ADD_K)
  // adds another raw render first, e.g. a pass lit only by a screen, so the two are toned together
  const char *rawIn = getenv("PT_RAW"), *addIn = getenv("PT_ADD");
  // PT_PANO=1: a panorama from the camera's position (equirectangular, 2:1), for the page's room
  const int pano = getenv("PT_PANO") != NULL;
  if (rawIn) {
    FILE *f = fopen(rawIn, "rb"); int w2 = 0, h2 = 0;
    if (!f || fread(&w2, 4, 1, f) != 1 || fread(&h2, 4, 1, f) != 1 || w2 != W || h2 != H || fread(img, sizeof(float), (size_t)W * H * 3, f) != (size_t)W * H * 3) { fprintf(stderr, "bad PT_RAW %s\n", rawIn); return 1; }
    fclose(f);
  }
  if (addIn) {
    float k = getenv("PT_ADD_K") ? atof(getenv("PT_ADD_K")) : 1, *extra = malloc(sizeof(float) * (size_t)W * H * 3);
    FILE *f = fopen(addIn, "rb"); int w2 = 0, h2 = 0;
    if (!f || fread(&w2, 4, 1, f) != 1 || fread(&h2, 4, 1, f) != 1 || w2 != W || h2 != H || fread(extra, sizeof(float), (size_t)W * H * 3, f) != (size_t)W * H * 3) { fprintf(stderr, "bad PT_ADD %s\n", addIn); return 1; }
    fclose(f);
    if (!rawIn) fprintf(stderr, "PT_ADD needs PT_RAW\n");
    for (size_t i = 0; i < (size_t)W * H * 3; i++) img[i] += k * extra[i];
    free(extra);
  }
  V fwd = norm(sub(cam.target, cam.pos)), right = norm(cross(fwd, cam.up)), up = cross(right, fwd);
  float th = tanf(cam.fov * PI / 360), tw = th * W / H;
  t0 = omp_get_wtime();
  int done = 0;
  if (!rawIn) {
#pragma omp parallel for schedule(dynamic, 1)
  for (int y = 0; y < H; y++) {
    Rng r; r.s = (uint64_t)(y * 9781 + 1) * 0x9E3779B97F4A7C15ULL; pcg(&r);
    for (int x = 0; x < W; x++) {
      V acc = v3(0, 0, 0);
      for (int s = 0; s < cam.spp; s++) {
        float px = (x + rnd(&r)) / W * 2 - 1, py = 1 - (y + rnd(&r)) / H * 2;
        V dir = norm(add(fwd, add(mul(right, px * tw), mul(up, py * th))));
        V o = cam.pos;
        if (pano) {
          // all the way round: the middle of the picture looks towards -z, its left edge and right edge
          // meet behind; the top is straight up
          float ph = px * PI, la = py * PI / 2;
          dir = v3(sinf(ph) * cosf(la), sinf(la), -cosf(ph) * cosf(la));
        } else if (cam.aperture > 0) {
          V fp = add(cam.pos, mul(dir, cam.focus / dot(dir, fwd)));
          float rr = sqrtf(rnd(&r)) * cam.aperture, ph = 2 * PI * rnd(&r);
          o = add(cam.pos, add(mul(right, rr * cosf(ph)), mul(up, rr * sinf(ph))));
          dir = norm(sub(fp, o));
        }
        V c = trace(o, dir, &r);
        if (!(c.x == c.x) || !(c.y == c.y) || !(c.z == c.z)) c = v3(0, 0, 0);
        acc = add(acc, c);
      }
      acc = mul(acc, 1.0f / cam.spp);
      float *o = &img[((size_t)y * W + x) * 3]; o[0] = acc.x; o[1] = acc.y; o[2] = acc.z;
    }
#pragma omp atomic
    done++;
    if (omp_get_thread_num() == 0 && done % 50 == 0) fprintf(stderr, "\r%d%%", done * 100 / H);
  }
  fprintf(stderr, "\rrendered in %.1fs\n", omp_get_wtime() - t0);
  // raw linear copy, for compositing and checks
  {
    char raw[1024]; snprintf(raw, sizeof raw, "%s.f32", argv[2]);
    FILE *f = fopen(raw, "wb"); if (f) { fwrite(&W, 4, 1, f); fwrite(&H, 4, 1, f); fwrite(img, sizeof(float), (size_t)W * H * 3, f); fclose(f); }
  }
  }
  // exposure and white balance, then bloom round the brightest things
  for (size_t i = 0; i < (size_t)W * H; i++) { img[i * 3] *= cam.exposure * post.wb.x; img[i * 3 + 1] *= cam.exposure * post.wb.y; img[i * 3 + 2] *= cam.exposure * post.wb.z; }
  if (post.bloom > 0) {
    float *b1 = malloc(sizeof(float) * W * H * 3), *b2 = malloc(sizeof(float) * W * H * 3);
    for (size_t i = 0; i < (size_t)W * H * 3; i++) { float v = img[i] - post.threshold; b1[i] = v > 0 ? v : 0; }
    memcpy(b2, b1, sizeof(float) * W * H * 3);
    gaussian(b1, W, H, W / 160 + 1);
    gaussian(b2, W, H, W / 40 + 1);
    for (size_t i = 0; i < (size_t)W * H * 3; i++) img[i] += post.bloom * (0.55f * b1[i] + 0.45f * b2[i]);
    free(b1); free(b2);
  }
  unsigned char *out = malloc((size_t)W * H * 3);
  Rng gr; gr.s = 12345; pcg(&gr);
  for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
    float *c = &img[((size_t)y * W + x) * 3];
    float dx = (x + 0.5f) / W - 0.5f, dy = (y + 0.5f) / H - 0.5f;
    float vig = 1 - post.vignette * (dx * dx + dy * dy) * 2.2f;
    for (int k = 0; k < 3; k++) {
      float v = aces(c[k] * vig);
      v = post.lift + (1 - post.lift) * v;
      v = clampf(0.5f + (v - 0.5f) * post.contrast, 0, 1);
      float s = toSrgb(v);
      float g = (rnd(&gr) + rnd(&gr) + rnd(&gr) - 1.5f) * post.grain;
      out[((size_t)y * W + x) * 3 + k] = (unsigned char)clampf(s * 255 + g * 255 + 0.5f, 0, 255);
    }
  }
  FILE *f = fopen(argv[2], "wb");
  fprintf(f, "P6\n%d %d\n255\n", W, H);
  fwrite(out, 1, (size_t)W * H * 3, f);
  fclose(f);
  return 0;
}
