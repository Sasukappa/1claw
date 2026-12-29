import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp } from './src/app.js'
import { FAKE_AGENT_KEY, startFake } from './src/fake-1claw.js'
import { connect } from './src/oneclaw.js'
import { openStore } from './src/store.js'

const root = import.meta.dirname
const demo = process.argv.includes('--demo')
const port = Number(process.env.PORT ?? 4100)
const address = `http://localhost:${port}`

const app = createApp(demo ? await demoOptions() : liveOptions())
app.on('error', error => {
  console.error(error.code === 'EADDRINUSE' ? `Port ${port} is busy. Try PORT=4200 npm start` : error)
  process.exit(1)
})
app.listen(port, '127.0.0.1', () => {
  console.log(`Workshop Certificates${demo ? ' (demo)' : ''} is running: ${address}`)
  if (!demo && !process.env.ONECLAW_AGENT_KEY) console.log('No 1claw key yet. Copy .env.example to .env and add yours.')
})

function liveOptions() {
  const apiKey = process.env.ONECLAW_AGENT_KEY
  return {
    store: openStore({ privateDir: join(root, 'data'), publicDir: join(root, 'docs') }),
    oneclaw: apiKey ? connect({ apiKey }) : null,
    approveUrl: 'https://1claw.co/approvals',
    suggestedSite: guessSite(),
  }
}

// Demo files go to a temporary folder, so they can't be published by accident.
async function demoOptions() {
  const fake = await startFake()
  const folder = mkdtempSync(join(tmpdir(), 'certificates-demo-'))
  const store = openStore({ privateDir: join(folder, 'data'), publicDir: join(folder, 'site') })
  store.saveIssuer({ name: 'Example Robotics Club', site: `${address}/check/`, demo: true })
  return { demo, store, oneclaw: connect({ apiKey: FAKE_AGENT_KEY, url: fake.url }), approveUrl: fake.url }
}

// The GitHub Pages address that belongs to this repository.
function guessSite() {
  try {
    const remote = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: root, encoding: 'utf8', stdio: 'pipe' })
    const [, owner, repo] = /github\.com[:/]([^/]+)\/(.+?)(?:\.git)?\s*$/.exec(remote)
    return `https://${owner.toLowerCase()}.github.io/${repo}/`
  } catch {
    return ''
  }
}
