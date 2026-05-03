import { defineConfig } from 'vite'
import path from 'path'

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  // Rapier ships as a WASM package. Vite's dep pre-bundler doesn't handle WASM,
  // so we exclude it — Vite will import it directly instead of pre-bundling it.
  optimizeDeps: {
    exclude: ['@dimforge/rapier3d-compat'],
  },
})
