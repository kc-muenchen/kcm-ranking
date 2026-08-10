import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * The dev server proxies /api to the backend rather than the app calling it
 * cross-origin.
 *
 * That makes development same-origin, exactly like production, where the app
 * and the API sit behind one host. Session cookies are httpOnly and SameSite
 * lax, which a cross-origin dev setup would silently drop - and it also avoids
 * the CORS allow-list needing a dev entry at all.
 *
 * Override the target with BACKEND_URL when the backend is not on 3001.
 */
const BACKEND_URL = process.env.BACKEND_URL || 'http://localhost:3001'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': {
        target: BACKEND_URL,
        changeOrigin: false,
        // Server-sent events must not be buffered by the proxy.
        ws: true
      }
    }
  }
})
