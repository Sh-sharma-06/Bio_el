import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
const target = process.env.SIM_API_ORIGIN || 'http://127.0.0.1:8000'
export default defineConfig({
  plugins: [react()], server: { port: 5173, strictPort: true, proxy: {
    '/sim/': target, '/experiments/': target, '/ws/': {target, ws:true}
  } }, test:{environment:'jsdom',include:['tests/**/*.test.jsx']}
})
