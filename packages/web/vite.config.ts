import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "Software Factory",
        short_name: "Factory",
        theme_color: "#1a1a2e",
        background_color: "#1a1a2e",
        display: "standalone",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png" },
        ],
      },
      // The app shell is cached; /api and /api/events always go to the network. push-sw.js shows push notifications.
      workbox: { navigateFallbackDenylist: [/^\/api\//], importScripts: ["push-sw.js"] },
    }),
  ],
  server: { proxy: { "/api": "http://127.0.0.1:3000" } },
});
