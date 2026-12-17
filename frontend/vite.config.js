import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // aws-amplify expects a Node-style `global` in a few places
  define: { global: 'globalThis' },
})
