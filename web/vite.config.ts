import path from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// En desarrollo: VITE_PI_HOST=192.168.1.57 npm run dev -> /api y el video van a la Pi.
const PI = process.env.VITE_PI_HOST ?? '127.0.0.1'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  server: {
    host: true,
    // '/api/stream' antes que '/api': Vite usa la primera clave que coincide.
    proxy: {
      '/api/stream': { target: `http://${PI}:8080`, rewrite: () => '/stream' },
      '/api': `http://${PI}:8000`,
    },
  },
  build: { chunkSizeWarningLimit: 800 },
})
