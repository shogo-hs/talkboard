import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const server = 'http://127.0.0.1:4870'
export default defineConfig({
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true, assetsDir: 'app', license: { fileName: 'licenses.md' } },
  server: { proxy: { '/api': server, '/frame': server, '/assets': server } },
})
