// The jar labels, drawn in Chromium with the site's fonts and saved as raw RGBA (w, h, then pixels)
// for the tracer: node labels.cjs
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright')
const fs = require('fs'), path = require('path')
const repo = __dirname
const font = (p) => 'data:font/woff2;base64,' + fs.readFileSync(path.join(repo, p)).toString('base64')
const SCENTS = require('./scents.json')
;(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined })
  const p = await b.newPage({ viewport: { width: 1200, height: 700 } })
  await p.setContent(`<style>@font-face{font-family:D;font-weight:600 900;src:url(${font('fonts/fraunces-faro.woff2')})}@font-face{font-family:S;font-weight:200 800;src:url(${font('fonts/bricolage.woff2')})}</style><p style="font-family:D">a</p><p style="font-family:S">a</p>`)
  await p.evaluate(() => document.fonts.ready)
  for (const s of SCENTS) {
    const data = await p.evaluate((s) => {
      const W = 1200, H = 600
      const c = document.createElement('canvas'); c.width = W; c.height = H
      const x = c.getContext('2d')
      x.fillStyle = s.paper; x.fillRect(0, 0, W, H)
      // paper tooth
      for (let i = 0; i < 9000; i++) { x.fillStyle = `rgba(80,60,40,${Math.random() * 0.035})`; x.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 2, 1) }
      x.fillStyle = s.ink; x.textAlign = 'center'
      x.font = '700 64px S'; x.letterSpacing = '22px'
      x.fillText('OAKMOTH', W / 2 + 11, 150)
      x.letterSpacing = '0px'
      x.fillRect(W / 2 - 70, 186, 140, 3)
      x.font = '600 34px S'; x.letterSpacing = '8px'
      x.fillText(s.no, W / 2 + 4, 250)
      x.letterSpacing = '-1px'
      x.font = `600 ${s.name.length > 14 ? 74 : 84}px D`
      x.fillText(s.name, W / 2, 352)
      x.font = '500 30px S'; x.letterSpacing = '0px'
      x.fillText(s.notes, W / 2, 410)
      x.font = '600 22px S'; x.letterSpacing = '6px'
      x.fillText('HAND-POURED IN LONDON  ·  SOY WAX  ·  220 G', W / 2 + 3, 520)
      const img = x.getImageData(0, 0, W, H)
      return { w: W, h: H, px: Array.from(img.data) }
    }, s)
    const head = Buffer.alloc(8); head.writeUInt32LE(data.w, 0); head.writeUInt32LE(data.h, 4)
    fs.writeFileSync(path.join(__dirname, `label-${s.id}.rgba`), Buffer.concat([head, Buffer.from(data.px)]))
    console.log('label', s.id)
  }
  await b.close()
})()
