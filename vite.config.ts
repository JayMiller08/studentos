import { fileURLToPath, URL } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { siteFiles } from './scripts/vite-site-files.ts'

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // robots.txt and sitemap.xml from src/lib/site-config.ts, and the guard
    // that fails a production build without VITE_SITE_URL.
    siteFiles(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.svg', 'icons/*.png'],
      manifest: {
        id: '/',
        name: 'StudentOS — Focus, Habits, Streaks & Squads',
        short_name: 'StudentOS',
        description:
          'Free focus timers, habit tracking, streaks, and small accountability squads.',
        theme_color: '#2563eb',
        background_color: '#f8fafc',
        display: 'standalone',
        start_url: '/app',
        scope: '/',
        orientation: 'portrait-primary',
        categories: ['education', 'productivity'],
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        shortcuts: [
          { name: 'Start a focus session', url: '/app/focus', short_name: 'Focus' },
          { name: 'Check habits', url: '/app/habits', short_name: 'Habits' },
          { name: 'Open squad', url: '/app/squad', short_name: 'Squad' },
        ],
      },
      workbox: {
        importScripts: ['/push-sw.js'],
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: '/index.html',
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            // Supabase Storage assets (avatars, attachments) — safe to serve stale.
            urlPattern: /^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'supabase-storage',
              expiration: { maxEntries: 200, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  server: {
    // Honour an assigned port so a second dev server can run alongside one
    // that already holds 5173. Nothing here depends on a fixed port: auth
    // redirects use VITE_APP_URL, and the app reads its own origin at runtime.
    port: Number(process.env.PORT) || 5173,
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-supabase', test: /node_modules[\\/]@supabase[\\/]/ },
            { name: 'vendor-qr', test: /node_modules[\\/](qrcode|jsqr)[\\/]/ },
            { name: 'vendor-motion', test: /node_modules[\\/](motion|framer-motion)[\\/]/ },
            { name: 'vendor-radix', test: /node_modules[\\/]@radix-ui[\\/]/ },
            {
              name: 'vendor-router-query',
              test: /node_modules[\\/](react-router|@tanstack[\\/]react-query)[\\/]/,
            },
            { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
          ],
        },
      },
    },
  },
})
