import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The frontend is a standalone static app. It talks to the backend (VITE_API_URL)
// and to the tracker agent on the user's laptop (VITE_AGENT_URL) directly; both
// allow this origin via CORS. See web/.env.example.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  build: { outDir: 'dist', chunkSizeWarningLimit: 900 },
});
