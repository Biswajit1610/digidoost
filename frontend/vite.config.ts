import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const BUILD_STAMP = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 12);
const APP_NATIVE_VERSION_NAME = '1.4';
const APP_WEB_VERSION = process.env.VITE_WEB_VERSION || `${APP_NATIVE_VERSION_NAME}.${BUILD_STAMP}`;

function emitWebVersionPlugin(): Plugin {
  return {
    name: 'digidoost-web-version',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'web-version.json',
        source: JSON.stringify(
          {
            appVersion: APP_NATIVE_VERSION_NAME,
            webVersion: APP_WEB_VERSION,
            builtAt: new Date().toISOString(),
          },
          null,
          2
        ),
      });
    },
  };
}

export default defineConfig({
  define: {
    __APP_WEB_VERSION__: JSON.stringify(APP_WEB_VERSION),
    __APP_NATIVE_VERSION_NAME__: JSON.stringify(APP_NATIVE_VERSION_NAME),
  },
  plugins: [
    react(),
    emitWebVersionPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      // globPatterns below covers all icons, favicon, and offline.html cleanly without duplicates
      includeAssets: [],
      manifest: {
        id: '/',
        name: 'Digidoost — Contact to Connection',
        short_name: 'Digidoost',
        description: 'All-day personal companion: notes, alarms, daily expenses, monthly budget, medicine schedules, routines, and friend & family relationships.',
        theme_color: '#FFFFFF',
        background_color: '#FFFFFF',
        display: 'standalone',
        orientation: 'any',
        scope: '/',
        start_url: '/?source=pwa',
        prefer_related_applications: false,
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        ignoreURLParametersMatching: [/^v$/, /^source$/, /^utm_/, /^fbclid$/],
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        globIgnores: ['**/icons/og-image.png'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [
          /^\/api\//,
          /^\/admin(\/|$)/,
          /^\/downloads\//,
          /^\/web-version\.json$/,
          /^\/sitemap\.xml$/,
          /^\/robots\.txt$/,
        ],
        runtimeCaching: [
          {
            urlPattern: /^\/api\//,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^\/admin(\/|$)/,
            handler: 'NetworkOnly',
          },
        ],
      },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react': ['react', 'react-dom', 'react-router-dom'],
          'vendor-charts': ['recharts'],
          'vendor-motion': ['framer-motion'],
          'vendor-query-i18n': ['@tanstack/react-query', 'i18next', 'react-i18next', 'axios'],
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
});
