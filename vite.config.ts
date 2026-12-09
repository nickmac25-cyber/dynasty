import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

function disableHmrClientWebSocket(): Plugin {
  return {
    name: "disable-hmr-client-websocket",
    apply: "serve",
    enforce: "post",
    transform(code, id) {
      if (
        id.includes("vite/dist/client/client.mjs") ||
        code.includes("transport.connect(createHMRHandler(handleMessage))")
      ) {
        const nextCode = code
          .replace(
            "transport.connect(createHMRHandler(handleMessage));",
            "/* HMR WebSocket disabled in proxy runtime */"
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            "else return; /* HMR send disabled in proxy runtime */"
          )
          .replace(
            'else throw new SendBeforeConnectError("invoke was called before connect");',
            "else return; /* HMR invoke disabled in proxy runtime */"
          );
        return {
          code: nextCode,
          map: null,
        };
      }
      return null;
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [
    react(),
    tailwindcss(),
    disableHmrClientWebSocket(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: [
        "icon.svg",
        "apple-touch-icon.png",
        "pwa-192x192.png",
        "pwa-512x512.png",
        "pwa-maskable-512x512.png",
      ],
      manifest: {
        id: "./",
        name: "Dynasty Desk Pro",
        short_name: "DynastyDesk",
        description:
          "Unified dynasty fantasy football analytics workbench with 6-source blended market valuations, Monte Carlo playoff odds, waiver lab, and live AI Dynasty GM.",
        theme_color: "#090d16",
        background_color: "#090d16",
        display: "standalone",
        start_url: "./",
        scope: "./",
        icons: [
          {
            src: "pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "pwa-maskable-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,ico,png,svg,woff,woff2,json}"],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts-cache",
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
            handler: "CacheFirst",
            options: {
              cacheName: "gstatic-fonts-cache",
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
            urlPattern: /\/api\/(market|players|news|nfl-state|weekly-context)/i,
            handler: "NetworkFirst",
            options: {
              cacheName: "dynasty-api-cache",
              networkTimeoutSeconds: 5,
              expiration: {
                maxEntries: 25,
                maxAgeSeconds: 60 * 60 * 24,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^https:\/\/api\.sleeper\.(app|com)\/.*/i,
            handler: "NetworkFirst",
            options: {
              cacheName: "sleeper-api-cache",
              networkTimeoutSeconds: 5,
              expiration: {
                maxEntries: 60,
                maxAgeSeconds: 60 * 60 * 24,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
      devOptions: {
        enabled: true,
        type: "module",
      },
    }),
  ],
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
    hmr: false,
    ws: false,
  },
});
