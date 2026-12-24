import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

export const VIBELIFE_WEB_MANIFEST = {
  id: '/',
  name: 'VibeLife — Social, Live Rooms & Holy Bible',
  short_name: 'VibeLife',
  description:
    'Share 24h stories and posts, watch vertical Vibes, join group video rooms, make private calls, and explore the Holy Bible, Trivia & Study Platform.',
  theme_color: '#080E1A',
  background_color: '#080E1A',
  lang: 'en',
  display: 'standalone' as const,
  display_override: ['window-controls-overlay', 'standalone'] as ('window-controls-overlay' | 'standalone')[],
  orientation: 'any' as const,
  categories: ['social', 'lifestyle', 'books'],
  start_url: '/app',
  scope: '/',
  icons: [
    {
      src: '/pwa-192x192.png',
      sizes: '192x192',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/pwa-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'any',
    },
    {
      src: '/pwa-maskable-512x512.png',
      sizes: '512x512',
      type: 'image/png',
      purpose: 'maskable',
    },
  ],
  shortcuts: [
    {
      name: 'Newsfeed & Stories',
      short_name: 'Feed',
      description: 'Open posts, photos, and 24-hour stories',
      url: '/app',
      icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
    },
    {
      name: 'Holy Bible & Trivia',
      short_name: 'Bible',
      description: 'Read 66 books, play Bible Trivia, and join Bible Studies',
      url: '/bible',
      icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
    },
    {
      name: 'Group Video Rooms',
      short_name: 'Rooms',
      description: 'Join or host a live group video room',
      url: '/today',
      icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
    },
    {
      name: 'Live Broadcasts',
      short_name: 'Live',
      description: 'Watch live streams and go live with stage guests',
      url: '/live',
      icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
    },
  ],
};

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg', 'apple-touch-icon.png'],
        manifest: VIBELIFE_WEB_MANIFEST,
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,woff,woff2}'],
          globIgnores: ['assets/aistudio/**', 'src/assets/**'],
          navigateFallbackDenylist: [/^\/api\//, /^\/ws\//, /^\/uploads\//, /^\/j\//, /^\/auth\//],
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: process.env.DISABLE_HMR !== 'true',
          type: 'module',
        },
      }),
      {
        name: 'dedupe-manifest-link',
        enforce: 'post',
        apply: 'build',
        transformIndexHtml: {
          order: 'post',
          handler(html: string) {
            let seen = false;
            return html.replace(/<link\b[^>]*\brel=["']manifest["'][^>]*>\s*/gi, (match) => {
              if (seen) {
                return '';
              }
              seen = true;
              return match;
            });
          },
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
