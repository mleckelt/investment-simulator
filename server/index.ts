import { join } from 'node:path'
import { createApp } from './app.ts'
import { MIN_PASSWORD_LENGTH } from './security.ts'

const port = Number(process.env.PORT ?? 5180)
const password = process.env.APP_PASSWORD?.trim() || null

function stop(message: string): never {
  console.error(message)
  process.exit(1)
}

if (process.env.RENDER && !password) stop('Set APP_PASSWORD: the app does not run on a public host without a password.')
if (password && password.length < MIN_PASSWORD_LENGTH) stop(`APP_PASSWORD must have at least ${MIN_PASSWORD_LENGTH} characters.`)

const server = createApp({ dist: join(import.meta.dirname, '..', 'dist'), password })
server.on('error', (e: NodeJS.ErrnoException) =>
  stop(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Try: PORT=5181 npm start` : e.message),
)
// Without a password the app is only reachable from this computer.
server.listen(port, password ? '0.0.0.0' : '127.0.0.1', () => console.log(`Investment simulator: http://localhost:${port}`))
process.on('SIGTERM', () => server.close(() => process.exit(0)))
