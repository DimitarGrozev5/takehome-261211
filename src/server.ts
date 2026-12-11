import { existsSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { loadEnvFile } from 'node:process'
import { createApp } from './app.ts'

if (existsSync('.env')) loadEnvFile()

const host = '127.0.0.1'
const port = Number(process.env.PORT ?? 3000)
const server = createApp().listen(port, host)

server.on('listening', () => {
  const address = server.address() as AddressInfo
  console.log(`Invoice API listening at http://${host}:${address.port}`)
})

server.on('error', (error) => {
  console.error(error.message)
  process.exitCode = 1
})
