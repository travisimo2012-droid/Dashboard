import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Read .env from the project root (one level up) so client + server share it.
export default defineConfig(({ mode }) => {
  const rootEnv = loadEnv(mode, '..', '');
  const port = Number(rootEnv.PORT) || 8787;

  return {
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: `http://localhost:${port}`,
          changeOrigin: true,
        },
      },
    },
  };
});
