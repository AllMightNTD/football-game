import { defineConfig } from 'vite'
import { resolve } from 'node:path'

const root = resolve('client')
export default defineConfig({
  root,
  server: {
    fs: { allow: [root, resolve('shared'), resolve('node_modules')] },
  },
  build: { outDir: resolve('dist/client'), emptyOutDir: true, target: 'es2022' },
})
