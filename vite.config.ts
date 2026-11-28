import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

// On GitHub Pages the app lives at /<repo>/ — the deploy workflow sets BASE_PATH.
const base = process.env.BASE_PATH || '/'

// https://vite.dev/config/
export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false, // registered from src/pwa.ts
      includeAssets: ['favicon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Casebook — planner, goals & people',
        short_name: 'Casebook',
        description: 'Day planner, goal tracker and personal CRM. Works offline.',
        lang: 'en',
        start_url: base,
        scope: base,
        id: base,
        display: 'standalone',
        // Chrome/Edge/Android: open in-scope links in the installed app, reusing its window
        handle_links: 'preferred',
        launch_handler: { client_mode: ['navigate-existing', 'auto'] },
        orientation: 'any',
        background_color: '#f5f4f0',
        theme_color: '#1f6f5c',
        categories: ['productivity', 'lifestyle'],
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Planner', url: `${base}#/`, icons: [{ src: 'pwa-192.png', sizes: '192x192' }] },
          { name: 'Goals', url: `${base}#/goals`, icons: [{ src: 'pwa-192.png', sizes: '192x192' }] },
          { name: 'Library', url: `${base}#/library`, icons: [{ src: 'pwa-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        // Precache the whole app shell so it boots with no network at all.
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
})
