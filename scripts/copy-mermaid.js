import { copyFileSync, mkdirSync } from 'node:fs'

mkdirSync('dist/board', { recursive: true })
copyFileSync('node_modules/mermaid/dist/mermaid.min.js', 'dist/board/mermaid.js')
copyFileSync('node_modules/mermaid/LICENSE', 'dist/board/mermaid.LICENSE')
