import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { duckdbApi } from './server/duckdbApi.ts'
import tailwindcss from '@tailwindcss/vite'
// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    // Path to the database written by scripts/addMatch.py; override with DUCKDB_PATH.
    duckdbApi({ dbPath: 'scripts/deadlock.duckdb' }),
  ],
  server: {
    proxy: {
      // Matches /api/query/playerStats, /api/query/matchList, etc.
      '/api/query': {
        target: 'http://localhost:5173',
        changeOrigin: true,
        rewrite: () => '/api/query', // Always forwards the exact path your backend expects
      },
    },
  },
})
