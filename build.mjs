// Builds the site into dist/, ready to serve from the root of a domain (Vercel runs this: see vercel.json).
// No packages needed: main.js and the modules it imports become one classic <script> inlined in the page
// (each module in a function of its own), the page's font goes in, and the pictures are copied over.
//   node build.mjs            build dist/
//   node build.mjs --serve    build, then serve it at http://localhost:4321
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'

const NAME = JSON.parse(readFileSync('package.json', 'utf8')).name
const src = 'site', out = 'dist'
// The site was made to live at pagesbyalexa.com/preview/<name>/; here it lives at the root
const rooted = (code) => code.replace(/(?<!\.com)\/preview\/[a-z]+\//g, '/')

function bundle(entry) {
  const order = [], seen = new Set()
  const visit = (file) => {
    if (seen.has(file)) return
    seen.add(file)
    const code = readFileSync(join(src, file), 'utf8')
    for (const m of code.matchAll(/^import\s*\{[^}]*\}\s*from\s*'\.\/([^']+)'/gm)) visit(m[1])
    order.push([file, code])
  }
  visit(entry)
  const parts = order.map(([file, code]) => {
    const names = [...code.matchAll(/^export\s+(?:const|let|function|class)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1])
    const body = code
      .replace(/^import\s*\{([^}]*)\}\s*from\s*'\.\/([^']+)'\s*;?/gm, (m, list, dep) => `const {${list}} = __m[${JSON.stringify(dep)}];`)
      .replace(/^export\s+(?=const|let|function|class)/gm, '')
    return `__m[${JSON.stringify(file)}] = (() => {\n${body}\nreturn { ${names.join(', ')} }\n})();`
  })
  return `(() => {\nconst __m = {};\n${parts.join('\n')}\n})();`
}

rmSync(out, { recursive: true, force: true })
mkdirSync(join(out, 'fonts'), { recursive: true })
cpSync('fonts/bricolage.woff2', join(out, 'fonts/bricolage.woff2'))
const script = rooted(bundle('main.js'))
const html = rooted(readFileSync(join(src, 'index.html'), 'utf8'))
  .replace('/*FONTS*/', () => "@font-face{font-family:'Bricolage Grotesque Variable';font-style:normal;font-display:swap;font-weight:100 900;src:url(/fonts/bricolage.woff2) format('woff2-variations');}")
  .replace('<!--SCRIPT-->', () => `<script>${script.replace(/<\/script/gi, '<\\/script')}</script>`)
  // pictures named on their own (fig.webp) are found from the root
  .replace(/(\b(?:src|href|poster)=")([^"/:#][^"]*\.(?:webp|jpe?g|png|svg|gif|mp4))"/g, (m, s, f) => `${s}/${f}"`)
writeFileSync(join(out, 'index.html'), html)
for (const f of readdirSync(src)) if (!/\.(html|js)$/.test(f)) cpSync(join(src, f), join(out, f), { recursive: true })
console.log(`dist/ written: index.html (${Math.round(html.length / 1024)} KB, script ${Math.round(script.length / 1024)} KB)`)

if (process.argv.includes('--serve')) {
  const TYPES = { '.html': 'text/html', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }
  createServer((req, res) => {
    let file = normalize(join(out, decodeURIComponent(new URL(req.url, 'http://x').pathname)))
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html')
    if (!file.startsWith(out) || !existsSync(file)) return res.writeHead(404).end()
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(readFileSync(file))
  }).listen(4321, () => console.log(`${NAME}: http://localhost:4321`))
}
