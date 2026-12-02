// Oakmoth: the page is a story told by a candle in 3D (scene.js). The scroll moves the camera, the light
// and the jars; you can tap the candle to light it or blow it out, drag it to turn it, and fill a basket.
// ?capture draws one exact frame at a time for a video: window.renderAt(seconds) sets the time of every
// animation and draws the 3D at that moment (with { draw: false }, everything but the 3D).
import { oakmoth } from './scene.js'

const capture = new URLSearchParams(location.search).has('capture')
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
const $ = (s, el = document) => el.querySelector(s)
const $$ = (s, el = document) => [...el.querySelectorAll(s)]
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t) }
let now = 0
const clock = () => (capture ? now : performance.now() / 1000)
if (capture) document.documentElement.classList.add('capture')

// ---------- The 3D ----------
const canvas = $('#stage')
let scene = null
try { scene = oakmoth(canvas, { keep: capture }) } catch (e) { document.documentElement.classList.add('no-gl'); console.warn('Oakmoth: no 3D here,', e.message) }
let labelled = false
document.fonts.ready.then(() => { if (scene) scene.relabel(); labelled = true })
// the pixels the 3D draws: sharp, but no more than a phone or a laptop can keep up with. A video can ask
// for its own (?capture=0.6: a page that ends up small on a laptop's screen in the video needs fewer)
const captureScale = capture ? parseFloat(new URLSearchParams(location.search).get('capture')) || 0 : 0
const scaleFor = (w, h) => captureScale || Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(2.3e6 / (w * h)))

// ---------- Where in the story the page is: 0 at the top, 1 when the second chapter is centred, ... ----------
const chapters = $$('[data-story]').sort((a, b) => a.dataset.story - b.dataset.story)
function storyAt() {
  const vh = innerHeight
  const c = chapters.map((el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2 - vh / 2 })
  if (c[0] >= 0) return 0
  for (let i = 0; i < c.length - 1; i++) if (c[i + 1] > 0) return i + -c[i] / (c[i + 1] - c[i])
  return c.length - 1
}

// ---------- The candle: it lights itself as the page opens; tap it to blow it out or light it again ----------
const hit = $('#hit'), tip = $('#tip')
let start = null
let lit = false, litAt = -10, touched = false
function setLit(on) {
  lit = on
  litAt = clock()
  touched = true
  $('#light span').textContent = lit ? 'Blow it out' : 'Light it'
}
$('#light').addEventListener('click', () => {
  setLit(!lit)
  if (scrollY > innerHeight * 0.5) scrollTo({ top: 0, behavior: reduced || capture ? 'auto' : 'smooth' })
})
// dragging the jar turns it; it carries on a little when let go
const spin = { held: null, base: 0, from: 0, v: 0, at: -10 }
const perPx = () => (Math.PI * 2) / Math.max(260, hit.offsetWidth * 2.4)
function spinAt(t) {
  if (spin.held !== null) return spin.held
  // let go, it carries on a little, then settles with its label to the front again
  const k = t - spin.at, end = spin.from + spin.v * 0.55
  const home = Math.round(end / (Math.PI * 2)) * Math.PI * 2
  return spin.from + spin.v * 0.55 * (1 - Math.exp(-k / 0.55)) + (home - end) * smooth(0.6, 1.8, k)
}
hit.addEventListener('pointerdown', (e) => {
  if (e.button > 0) return
  const id = e.pointerId, x0 = e.clientX, trail = [[clock(), x0]]
  let moved = false
  spin.held = spin.base = spinAt(clock())
  hit.classList.add('dragging')
  const mv = (ev) => {
    if (ev.pointerId !== id) return
    if (Math.abs(ev.clientX - x0) > 6) moved = true
    trail.push([clock(), ev.clientX])
    if (trail.length > 5) trail.shift()
    spin.held = spin.base + (ev.clientX - x0) * perPx()
  }
  const up = (ev) => {
    if (ev.pointerId !== id) return
    removeEventListener('pointermove', mv)
    removeEventListener('pointerup', up)
    removeEventListener('pointercancel', up)
    hit.classList.remove('dragging')
    const [t0, a] = trail[0], [t1, b] = trail[trail.length - 1]
    spin.from = spin.held
    spin.held = null
    spin.v = moved && t1 - t0 > 0.01 ? ((b - a) / (t1 - t0)) * perPx() : 0
    spin.at = clock()
    if (!moved) setLit(!lit)
  }
  addEventListener('pointermove', mv)
  addEventListener('pointerup', up)
  addEventListener('pointercancel', up)
})
hit.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setLit(!lit) } })

// the four coloured dots under each scent take you to that scent
$$('[data-go]').forEach((b) => b.addEventListener('click', () => {
  const el = chapters[+b.dataset.go + 1], r = el.getBoundingClientRect()
  scrollTo({ top: scrollY + r.top + r.height / 2 - innerHeight / 2, behavior: reduced || capture ? 'auto' : 'smooth' })
}))

// ---------- The basket ----------
const SHOP = { fig: ['Fig Leaf', 34], bonfire: ['Bonfire Tea', 34], orange: ['Orange Blossom', 34], linen: ['Clean Linen', 34], set: ['The four, in a box', 120] }
const basket = new Map()
const money = (n) => `£${n}`
function renderBasket() {
  const lines = $('#lines')
  let count = 0, total = 0
  lines.innerHTML = basket.size ? '' : '<p class="empty">Your basket is empty. Orange Blossom is a good place to start.</p>'
  for (const [id, q] of basket) {
    const [name, price] = SHOP[id]
    count += q
    total += q * price
    const el = document.createElement('div')
    el.className = 'line'
    el.innerHTML = `<img src="/preview/oakmoth/${id}.webp" alt=""><div><h3>${name}</h3><small>${money(price)} each</small><div class="qty"><button type="button" data-q="-1" aria-label="One fewer">−</button><span>${q}</span><button type="button" data-q="1" aria-label="One more">+</button></div></div><b>${money(q * price)}</b>`
    $$('[data-q]', el).forEach((b) => b.addEventListener('click', () => {
      const v = (basket.get(id) || 0) + +b.dataset.q
      if (v > 0) basket.set(id, v)
      else basket.delete(id)
      renderBasket()
    }))
    lines.append(el)
  }
  $('#count').textContent = count
  $('#basket-btn').setAttribute('aria-label', `Basket, ${count} item${count === 1 ? '' : 's'}`)
  $('#subtotal').textContent = money(total)
  $('#free').textContent = total >= 50 ? 'Delivery is free' : total ? `${money(50 - total)} more for free delivery` : 'Free delivery on orders over £50'
}
function openBasket(on) {
  document.documentElement.classList.toggle('open', on)
  $('#drawer').setAttribute('aria-hidden', String(!on))
  if (!on) $('#note').classList.remove('on')
}
$('#basket-btn').addEventListener('click', () => openBasket(true))
$('#basket-close').addEventListener('click', () => openBasket(false))
$('#shade').addEventListener('click', () => openBasket(false))
addEventListener('keydown', (e) => { if (e.key === 'Escape') openBasket(false) })
$('#checkout').addEventListener('click', () => $('#note').classList.add('on'))
// Add: a photo of the candle flies from the jar on the screen into the basket, and the count jumps
const flyers = [], added = []
let jarBox = null
$$('[data-add]').forEach((b) => b.addEventListener('click', () => {
  const id = b.dataset.add
  basket.set(id, (basket.get(id) || 0) + 1)
  const r = jarBox && !document.documentElement.classList.contains('no-gl') ? jarBox : b.getBoundingClientRect()
  const w = Math.max(60, r.right - r.left), h = w * 1.25
  const el = new Image()
  el.src = `/preview/oakmoth/${id}.webp`
  el.className = 'flyer'
  el.alt = ''
  el.style.width = `${w}px`
  el.style.height = `${h}px`
  document.body.append(el)
  flyers.push({ el, from: { left: (r.left + r.right) / 2 - w / 2, top: (r.top + r.bottom) / 2 - h / 2, width: w, height: h }, at: clock() })
  added.push({ b, at: clock(), text: $('span', b).textContent })
  b.classList.add('done')
  $('span', b).textContent = 'Added'
}))
function drawFlyers(t) {
  const to = $('#basket-btn').getBoundingClientRect()
  for (let i = flyers.length - 1; i >= 0; i--) {
    const f = flyers[i], k = (t - f.at) / 0.85
    if (k >= 1) {
      f.el.remove()
      flyers.splice(i, 1)
      renderBasket()
      const c = $('#basket-btn')
      c.classList.remove('bump')
      void c.offsetWidth
      c.classList.add('bump')
      continue
    }
    // along an arc, getting smaller, gone into the basket
    const e = 1 - Math.pow(1 - clamp(k), 2.2)
    const x0 = f.from.left + f.from.width / 2, y0 = f.from.top + f.from.height / 2
    const x1 = to.left + to.width / 2, y1 = to.top + to.height / 2
    const x = x0 + (x1 - x0) * e, y = y0 + (y1 - y0) * e - Math.sin(Math.PI * e) * 120
    f.el.style.transform = `translate(${(x - f.from.width / 2).toFixed(1)}px, ${(y - f.from.height / 2).toFixed(1)}px) scale(${(1 - 0.9 * e).toFixed(3)})`
    f.el.style.opacity = (Math.min(1, k * 6) * (1 - smooth(0.78, 1, k))).toFixed(3)
  }
  for (let i = added.length - 1; i >= 0; i--) {
    if (t - added[i].at < 1.8) continue
    added[i].b.classList.remove('done')
    $('span', added[i].b).textContent = added[i].text
    added.splice(i, 1)
  }
}

// ---------- Each frame: the story, the words in view, the header, the 3D ----------
const head = $('#head'), visit = $('#visit')
const panels = chapters.map((el) => $('.panel', el))
let story = 0
// draw: false moves everything on without drawing the 3D (a video catching up to where it left off)
function tick(t, draw = true) {
  if (start === null) start = t
  const vh = innerHeight, w = innerWidth
  story = storyAt()
  chapters.forEach((el, i) => {
    const r = el.getBoundingClientRect()
    const off = Math.abs(r.top + r.height / 2 - vh / 2)
    panels[i].style.setProperty('--p', (i === 0 && scrollY < 40 ? 1 : 1 - smooth(vh * 0.28, vh * 0.62, off)).toFixed(3))
  })
  head.classList.toggle('solid', scrollY > 30)
  head.classList.toggle('night', story > 6.55 && story < 7.55)
  // the candle lights itself a moment after the page opens, unless someone got there first
  if (!touched && !lit && t - start >= 0.9) { lit = true; litAt = start + 0.9 }
  const covered = visit.getBoundingClientRect().top < 0
  canvas.style.visibility = covered ? 'hidden' : 'visible'
  if (scene && !covered && draw) {
    const k = lit ? smooth(0, 0.5, t - litAt) : 1 - smooth(0, 0.35, t - litAt)
    const flare = lit ? Math.exp(-(((t - litAt - 0.12) / 0.1) ** 2)) : 0
    const info = scene.frame(t, story, { width: w, height: vh, dpr: scaleFor(w, vh), lit: k, flare, spin: spinAt(t), intro: (t - start) / 1.4 })
    jarBox = info.jar
    // the place you can touch the jar follows it round the screen
    const pad = 12
    hit.style.transform = `translate(${(info.jar.left - pad).toFixed(1)}px, ${(info.jar.top - pad * 3).toFixed(1)}px)`
    hit.style.width = `${(info.jar.right - info.jar.left + pad * 2).toFixed(1)}px`
    hit.style.height = `${(info.jar.bottom - info.jar.top + pad * 4).toFixed(1)}px`
    // and a little note says what it does, in the first and the glass chapters
    const say = story < 0.45 ? (lit ? 'Tap the flame to blow it out' : 'Tap the candle to light it') : story > 4.6 && story < 5.4 ? 'Drag to turn it' : ''
    if (say && $('span', tip).textContent !== say) $('span', tip).textContent = say
    $('use', tip).setAttribute('href', story > 4.5 ? '#i-turn' : '#i-match')
    tip.classList.toggle('on', !!say && t - start > 2.2)
    tip.style.transform = `translate(${((info.jar.left + info.jar.right) / 2 - tip.offsetWidth / 2).toFixed(1)}px, ${(info.jar.bottom + 14).toFixed(1)}px)`
  }
  drawFlyers(t)
}
renderBasket()
if (!capture) {
  const loop = () => { tick(clock()); requestAnimationFrame(loop) }
  requestAnimationFrame(loop)
}

// ---------- Capture: one exact frame at a time ----------
if (capture) {
  document.documentElement.style.scrollBehavior = 'auto'
  $$('img[loading="lazy"]').forEach((im) => (im.loading = 'eager'))
  // the photos that fly into the basket, ready before the first frame
  const photos = Object.keys(SHOP).map((id) => { const im = new Image(); im.src = `/preview/oakmoth/${id}.webp`; return im })
  // Every animation starts when it first shows up (the ones running when the page opened, at 0) and is
  // then set by hand to the time asked for
  const started = new WeakMap()
  let first = true
  window.renderAt = (seconds, { draw = true } = {}) => {
    now = seconds
    const ms = seconds * 1000
    for (const a of document.getAnimations()) {
      if (!started.has(a)) { started.set(a, first ? 0 : ms); a.pause() }
      a.currentTime = ms - started.get(a)
    }
    first = false
    tick(seconds, draw)
  }
  window.sceneReady = () => document.fonts.status === 'loaded' && labelled && photos.every((im) => im.complete) && (!scene || scene.ready())
}
