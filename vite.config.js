import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiPort = env.PORT || 3000;
  return {
    plugins: [react()],
    build: {
      // The app ships as one script with no lazy-loaded chunks. In-app previews load the
      // page inside a sandboxed frame where chunks fetched later cannot be resolved, and
      // Vite's preload helper fails there for the same reason.
      modulePreload: false,
    },
    server: {
      // In development the API runs as a separate process (see `npm run dev`).
      proxy: { '/api': `http://localhost:${apiPort}` },
    },
  };
});
