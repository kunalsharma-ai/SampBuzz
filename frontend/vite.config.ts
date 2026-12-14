import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development, API calls are proxied to the local backend. In production the nginx gateway
// routes /api, /r and /sb.js to the API container and everything else to this SPA.
export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:4000', '/r/': 'http://localhost:4000', '/m/': 'http://localhost:4000' } },
  build: { sourcemap: false, chunkSizeWarningLimit: 600 },
});
