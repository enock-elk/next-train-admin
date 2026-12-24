import { defineConfig } from 'astro/config';
import tailwind from '@astrojs/tailwind';
import AstroPWA from '@vite-pwa/astro';

const isGitHubPages = process.env.GITHUB_ACTIONS === 'true' || process.env.PUBLIC_BASE_PATH === '/next-train-admin';
const rawBase = (process.env.PUBLIC_BASE_PATH || (isGitHubPages ? '/next-train-admin' : '/') || '/').trim();
const baseWithSlash = rawBase === '/' || rawBase === ''
  ? '/'
  : `/${rawBase.replace(/^\/+|\/+$/g, '')}/`;
const site = process.env.PUBLIC_SITE_URL
  || (isGitHubPages ? 'https://enock-elk.github.io' : 'http://localhost:4321');

export default defineConfig({
  site,
  base: baseWithSlash,
  trailingSlash: 'ignore',
  integrations: [
    tailwind(),
    AstroPWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      base: baseWithSlash,
      scope: baseWithSlash,
      devOptions: { enabled: false },
      workbox: {
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,ico,webmanifest,json}'],
        globIgnores: [
          '**/node_modules/**',
          '**/images/schedules/**',
          '**/data/full-database.json',
          '**/tracks/**',
        ],
        navigateFallback: 'index.html',
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.endsWith('/app-version.json'),
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^https:\/\/(.*?firebaseio\.com|.*?googleapis\.com|.*?gstatic\.com|.*?workers\.dev|.*?nexttrain\.co\.za)\/.*/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: ({ request }) => request.destination === 'image',
            handler: 'CacheFirst',
            options: {
              cacheName: 'admin-images',
              expiration: { maxEntries: 80, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
      manifestFilename: 'manifest.json',
      manifest: {
        name: 'Next Train Ops',
        short_name: 'NT Ops',
        description: 'Operator console for Next Train alerts, schedules, feedback, and system health.',
        background_color: '#0b0d12',
        theme_color: '#0b0d12',
        display: 'standalone',
        scope: baseWithSlash,
        id: `${baseWithSlash}ops`,
        start_url: baseWithSlash,
        icons: [
          {
            src: `${baseWithSlash}icons/icon-192.png`,
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `${baseWithSlash}icons/icon-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
        ],
        categories: ['business', 'utilities'],
        dir: 'ltr',
        lang: 'en',
      },
    }),
  ],
});
