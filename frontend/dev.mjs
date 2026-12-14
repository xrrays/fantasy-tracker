// One local command starts both processes; reuse an already running RAY API.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { setTimeout as delay } from 'node:timers/promises'

const url = 'http://127.0.0.1:5174/'
const openRequested = process.argv.includes('--open')
async function dashboardReady() {
  try {
    const response = await fetch(new URL('/api/v1/dashboard', url), { signal: AbortSignal.timeout(2000) })
    if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) return false
    const snapshot = await response.json()
    return typeof snapshot.running === 'boolean' && typeof snapshot.budget === 'number' && 'data' in snapshot
  } catch {
    return false
  }
}

async function waitForDashboard() {
  const until = Date.now() + 30000
  while (Date.now() < until) {
    if (await dashboardReady()) return
    await delay(350)
  }
  throw new Error('The dashboard API did not start. Check the backend output and local setup.')
}

function openDashboard() {
  const browser = spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true, stdio: 'ignore' })
  browser.on('error', () => console.error('Could not open the browser. Open ' + url + ' manually.'))
  browser.unref()
}

if (openRequested && process.platform !== 'win32') {
  throw new Error('The desktop shortcut launcher is for Windows.')
}
if (openRequested && await dashboardReady()) {
  openDashboard()
} else {
  await serve()
}

async function serve() {

  const root = fileURLToPath(new URL('../', import.meta.url))
  const python = fileURLToPath(new URL('../.venv/Scripts/python.exe', import.meta.url))
  const unixPython = fileURLToPath(new URL('../.venv/bin/python', import.meta.url))
  let backend
  let server
  try {
    const response = await fetch('http://127.0.0.1:8001/api/v1/dashboard', { signal: AbortSignal.timeout(1500) })
    if (!response.ok || !('budget' in await response.json())) throw new Error('Not a RAY backend')
    console.log('Using the running RAY backend on port 8001.')
  } catch {
    const executable = existsSync(python) ? python : existsSync(unixPython) ? unixPython : 'python'
    backend = spawn(executable, ['-m', 'backend.server'], { cwd: root, stdio: 'inherit', windowsHide: true })
    backend.on('error', () => console.error('Backend failed to start. Install backend/requirements.txt in .venv.'))
    backend.on('exit', code => { if (code) console.error(`Backend stopped (${code}). Check Python dependencies or port 8001.`) })
  }
  try {
    server = await createServer()
    await server.listen()
    server.printUrls()
    if (openRequested) {
      await waitForDashboard()
      openDashboard()
    }
  } catch (error) {
    backend?.kill()
    await server?.close()
    throw error
  }
  let closing = false
  async function close() {
    if (closing) return
    closing = true
    backend?.kill()
    await server?.close()
    process.exit()
  }
  process.on('SIGINT', close)
  process.on('SIGTERM', close)
}
