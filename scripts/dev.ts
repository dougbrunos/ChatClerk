import { spawn } from 'node:child_process'

// The server restarts when its code changes; Vite updates the dashboard in place.
const children = [
  ['--watch', '--watch-preserve-output', 'src/index.ts'],
  ['node_modules/vite/bin/vite.js', 'web'],
].map((args) => spawn(process.execPath, args, { stdio: 'inherit' }))

function stop() {
  for (const c of children) c.kill()
}
for (const c of children) c.on('exit', stop)
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, stop)
