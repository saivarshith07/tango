import { connect } from 'node:net'

/** Runs before `dev` and `phone`, so a second copy stops here instead of half starting. */
const port = Number(process.env.PORT ?? 8787)
const socket = connect(port, '127.0.0.1')

socket.on('error', () => process.exit(0))
socket.on('connect', () => {
  console.error(`
  Tango is already running in another terminal (port ${port} is in use).
  Press Ctrl + C there, then run this again.
`)
  process.exit(1)
})
