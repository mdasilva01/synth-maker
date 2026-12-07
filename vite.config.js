import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      // The synth, and the sound check-up's own page.
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        checkup: fileURLToPath(new URL('./checkup.html', import.meta.url)),
      },
    },
  },
})
