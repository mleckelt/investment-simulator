import { join } from 'node:path'
import { parseUsers, type User } from './access.ts'
import { createApp } from './app.ts'

const port = Number(process.env.PORT ?? 5180)

function stop(message: string): never {
  console.error(message)
  process.exit(1)
}

let users: User[] = []
try {
  users = parseUsers(process.env.APP_USERS)
} catch (e) {
  stop((e as Error).message)
}
const hosted = users.length > 0
if (process.env.RENDER && !hosted)
  stop('APP_USERS is empty: on a public host the app needs at least one person with access. Run: npm run access -- name')

const server = createApp({ dist: join(import.meta.dirname, '..', 'dist'), users: hosted ? users : null })
server.on('error', (e: NodeJS.ErrnoException) =>
  stop(e.code === 'EADDRINUSE' ? `Port ${port} is in use. Try: PORT=5181 npm start` : e.message),
)
// Without a login the app is only reachable from this computer.
server.listen(port, hosted ? '0.0.0.0' : '127.0.0.1', () => console.log(`Investment simulator: http://localhost:${port}`))
process.on('SIGTERM', () => server.close(() => process.exit(0)))
