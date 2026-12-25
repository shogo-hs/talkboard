import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

mkdirSync('dist/board', { recursive: true })
copyFileSync('node_modules/mermaid/dist/mermaid.min.js', 'dist/board/mermaid.js')
copyFileSync('node_modules/mermaid/LICENSE', 'dist/board/mermaid.LICENSE')

// Line icons. The hidden ones are what Lucide has dropped, company logos among them; those are not ours to hand out.
const { icons, aliases } = JSON.parse(readFileSync('node_modules/@iconify-json/lucide/icons.json', 'utf8'))
const shown = Object.entries(icons).filter(([, icon]) => !icon.hidden).map(([name, icon]) => [name, icon.body])
const bodies = Object.fromEntries(shown)
for (const [name, { parent }] of Object.entries(aliases)) if (bodies[parent]) bodies[name] ??= bodies[parent]
writeFileSync('dist/icons.json', JSON.stringify(bodies))
copyFileSync('node_modules/lucide-react/LICENSE', 'dist/icons.LICENSE')
