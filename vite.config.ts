import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { duckdbApi } from './server/duckdbApi.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    // Path to the database written by scripts/addMatch.py; override with DUCKDB_PATH.
    duckdbApi({ dbPath:'scripts/deadlock.duckdb' }),
  ],
})
