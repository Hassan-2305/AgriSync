import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Everything under /api is forwarded to Django, so the browser never makes cross-origin calls.
const apiTarget = process.env.VITE_API_PROXY_TARGET || 'http://localhost:8010'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    watch: { usePolling: true }, // hot reload on Docker / Windows bind mounts
    proxy: { '/api': { target: apiTarget, changeOrigin: true }, '/media': { target: apiTarget, changeOrigin: true } },
  },
})
