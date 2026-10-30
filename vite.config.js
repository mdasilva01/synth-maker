import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      // Two pages: the synth and the blind song game.
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        song: resolve(import.meta.dirname, 'song.html'),
      },
    },
  },
})
