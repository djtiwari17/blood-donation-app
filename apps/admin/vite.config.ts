import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  // Served from https://api.redhealthcommunity.cloud/admin (same origin as the
  // API, so the relative "/v1" calls work without CORS).
  base: '/admin/',
  plugins: [react()],
  resolve: {
    alias: {
      '@blood-donation/types': path.resolve(__dirname, '../../packages/types/src/index.ts'),
    },
  },
  server: {
    port: 3001,
    proxy: {
      '/v1': {
        // Override with VITE_API_TARGET to develop against the live API.
        target: process.env.VITE_API_TARGET || 'http://localhost:3000',
        changeOrigin: true,
        secure: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
  },
});
