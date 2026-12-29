import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { checkCertificate, readLink } from '../docs/lib/proof.js'
import { createApp } from '../src/app.js'
import { FAKE_AGENT_KEY, startFake } from '../src/fake-1claw.js'
import { connect } from '../src/oneclaw.js'
import { openStore } from '../src/store.js'

const folder = mkdtempSync(join(tmpdir(), 'certificates-'))
const publicDir = join(folder, 'public')
const fake = await startFake()

async function start(options) {
  const app = createApp({
    store: openStore({ privateDir: join(folder, 'private'), publicDir }),
    oneclaw: connect({ apiKey: FAKE_AGENT_KEY, url: fake.url }),
    approveUrl: fake.url,
    patience: 0,
    ...options,
  })
  await new Promise(resolve => app.listen(0, '127.0.0.1', resolve))
  after(() => { app.closeAllConnections(); app.close() })
  return `http://localhost:${app.address().port}`
}

const home = await start()
after(() => { fake.close(); rmSync(folder, { recursive: true }) })

async function call(method, path, body, base = home) {
  const response = await fetch(base + path, {
    method,
    headers: body && { 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  })
  return { status: response.status, ...await response.json() }
}

const form = {
  title: 'Git workshop',
  date: '2026-12-16',
  hours: '3',
  signer: 'Mara Ionescu',
  role: 'Trainer',
  language: 'ro',
  names: 'Ana Pop\nȘtefan Țăranu\nDan Marin',
}

const publicFile = name => JSON.parse(readFileSync(join(publicDir, name), 'utf8'))

// Checks a link the way a stranger would: with nothing but the public files.
async function check(link) {
  const { batchId, person } = readLink(link)
  return (await checkCertificate({
    batchId,
    person,
    published: publicFile(`batches/${batchId}.json`),
    issuer: publicFile('issuer.json'),
    keys: publicFile('keys.json').keys,
    cancelled: publicFile('cancelled.json'),
  })).verdict
}

async function issue() {
  const { id } = await call('POST', '/api/batches', form)
  const { approvalId } = JSON.parse(readFileSync(join(folder, 'private', `${id}.json`), 'utf8'))
  fake.decide(approvalId, 'approved')
  return call('POST', `/api/batches/${id}/check`)
}

test('asks who the organiser is first', async () => {
  assert.equal((await call('GET', '/api/state')).issuer.name, '')
  const { status, error } = await call('POST', '/api/batches', form)
  assert.equal(status, 400)
  assert.match(error, /organiser/)

  assert.equal((await call('PUT', '/api/issuer', { name: 'Example Robotics Club', site: 'example.org' })).status, 400)
  const { issuer } = await call('PUT', '/api/issuer', { name: ' Example Robotics Club ', site: 'https://example.org/check' })
  assert.deepEqual(issuer, { name: 'Example Robotics Club', site: 'https://example.org/check/', org_ids: [] })
})

test('explains what is missing', async () => {
  for (const [change, message] of [
    [{ title: ' ' }, /Workshop/],
    [{ date: '2026-02-31' }, /date/],
    [{ hours: '-1' }, /[Hh]ours/],
    [{ signer: '' }, /signs/],
    [{ names: '\n \n' }, /name/],
    [{ names: 'x'.repeat(81) }, /too long/],
    [{ language: 'fr' }, /language/],
  ]) {
    const { status, error } = await call('POST', '/api/batches', { ...form, ...change })
    assert.equal(status, 400, JSON.stringify(change))
    assert.match(error, message)
  }
})

test('nothing is published before a person approves', async () => {
  const batch = await call('POST', '/api/batches', form)
  assert.equal(batch.status, 200)
  assert.equal(batch.state, 'waiting')
  assert.equal((await call('POST', `/api/batches/${batch.id}/check`)).state, 'waiting')
  assert.deepEqual(readdirSync(join(publicDir, 'batches')), [])

  const asked = [...fake.approvals.values()].at(-1).request
  assert.equal(asked.action, 'certificates.issue')
  assert.ok(JSON.stringify(asked.summary).includes(batch.listCode))
  assert.ok(!/Ana|tefan|Marin/.test(JSON.stringify(asked)), 'names must not be sent to 1claw')
})

test('approved certificates check out, and the public files hold no names', async () => {
  const batch = await issue()
  assert.equal(batch.state, 'issued')
  assert.equal(batch.people.length, 3)
  for (const { link } of batch.people) {
    assert.ok(link.startsWith('https://example.org/check/#'))
    assert.equal(await check(link), 'genuine')
  }
  assert.ok(!/Ana|tefan|Marin/.test(readFileSync(join(publicDir, 'batches', `${batch.id}.json`), 'utf8')))
  assert.equal(publicFile('issuer.json').org_ids.length, 1)
})

test('one certificate can be cancelled without touching the others', async () => {
  const { id, people: [ana, stefan] } = await issue()
  const after = await call('POST', `/api/batches/${id}/cancel`, { code: ana.code })
  assert.equal(after.people[0].cancelled, true)
  assert.equal(await check(ana.link), 'cancelled')
  assert.equal(await check(stefan.link), 'genuine')
  assert.equal((await call('POST', `/api/batches/${id}/cancel`, { code: 'unknown' })).status, 404)
})

test('knows whether the public site has a batch yet', async () => {
  const { id, people } = await issue()
  const live = async site => {
    await call('PUT', '/api/issuer', { name: 'Example Robotics Club', site })
    return (await call('GET', `/api/batches/${id}/live`)).live
  }
  assert.equal(await live(`${home}/not-published/`), false)
  assert.equal(await live(`${home}/check/`), true)
  await call('POST', `/api/batches/${id}/cancel`, { code: people[0].code })
  assert.equal(await live(`${home}/check/`), true)
})

test('a rejected or withdrawn batch stays unpublished', async () => {
  for (const decision of ['rejected', 'cancelled']) {
    const { id } = await call('POST', '/api/batches', form)
    if (decision === 'rejected') fake.decide([...fake.approvals.keys()].at(-1), 'rejected')
    else await call('POST', `/api/batches/${id}/withdraw`)
    assert.equal((await call('POST', `/api/batches/${id}/check`)).state, decision)
    assert.ok(!existsSync(join(publicDir, 'batches', `${id}.json`)))
  }
})

test('the link list opens in Excel with its diacritics', async () => {
  const { id, people } = await issue()
  const response = await fetch(`${home}/api/batches/${id}/links.csv`)
  const bytes = Buffer.from(await response.arrayBuffer())
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf])
  assert.ok(bytes.toString('utf8').includes(`"Ștefan Țăranu","${people[1].link}"`))
})

test('a wrong key or no key gives a useful message', async () => {
  const wrong = await start({ oneclaw: connect({ apiKey: 'ocv_wrong', url: fake.url }) })
  assert.match((await call('POST', '/api/batches', form, wrong)).error, /\.env/)
  const offline = await start({ oneclaw: connect({ apiKey: FAKE_AGENT_KEY, url: 'http://localhost:1' }) })
  assert.match((await call('POST', '/api/batches', form, offline)).error, /internet/)
  const none = await start({ oneclaw: null })
  assert.equal((await call('GET', '/api/state', undefined, none)).ready, false)
  assert.match((await call('POST', '/api/batches', form, none)).error, /\.env/)
})

// fetch() won't send a fake Host header, so these use the plain client.
function raw(path, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const { port, host } = new URL(home)
    httpRequest({ port, path, method, headers: { host, ...headers } }, response => {
      response.resume()
      resolve(response.statusCode)
    }).on('error', reject).end()
  })
}

test('other websites cannot use the app', async () => {
  assert.equal(await raw('/api/state'), 200)
  assert.equal(await raw('/api/state', { host: 'evil.example' }), 403)
  assert.equal(await raw('/api/state', { origin: 'https://evil.example' }), 403)
  assert.equal(await raw('/api/batches/abcd1234/withdraw', { origin: 'https://evil.example' }, 'POST'), 403)
})

test('only the app and the site are served', async () => {
  for (const path of ['/', '/app.js', '/check/', '/check/lib/proof.js']) assert.equal(await raw(path), 200, path)
  for (const path of ['/package.json', '/../package.json', '/..%2fpackage.json', '/check/..%2f..%2fpackage.json', '/check/%2e%2e/%2e%2e/package.json', '/api/nothing', '/check/batches/']) {
    assert.equal(await raw(path), 404, path)
  }
})
