import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { handleApi, ISOLATION_HEADERS } from './server/api.ts'

const api: Plugin = {
  name: 'local-api',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      handleApi(req, res).then((handled) => handled || next(), next)
    })
  },
}

export default defineConfig({
  plugins: [react(), api],
  worker: { format: 'es' },
  server: { host: '127.0.0.1', port: 5179, headers: ISOLATION_HEADERS },
})
