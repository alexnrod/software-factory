# Task ID: 20

**Title:** Set up React/Vite web package

**Status:** done

**Dependencies:** 2 ✓

**Priority:** medium

**Description:** Initialize packages/web with React, Vite, TypeScript, configure as installable PWA with manifest and service worker.

**Details:**

1. Initialize packages/web with Vite React-TS template
2. Install vite-plugin-pwa for PWA support
3. Create manifest.json with app name, icons, theme
4. Configure service worker for offline caching
5. Set up API proxy to engine in vite.config.ts for development
6. Add build script that outputs to dist/

```typescript
// packages/web/vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'Software Factory',
        short_name: 'Factory',
        theme_color: '#1a1a2e',
        icons: [{ src: '/icon-192.png', sizes: '192x192', type: 'image/png' }],
      },
    }),
  ],
  server: {
    proxy: { '/api': 'http://localhost:3000' },
  },
});
```

**Test Strategy:**

pnpm build in web package succeeds, output includes manifest.json and service worker, dev server proxies API requests correctly.
