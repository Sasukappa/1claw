// The organiser's app: a small web server that only this computer can use.
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, sep } from 'node:path'
import { json } from 'node:stream/consumers'
import { fileURLToPath } from 'node:url'
import { makeLink } from '../docs/lib/proof.js'
import { readIssuer, requestBatch, updateBatch } from './batches.js'
import { Problem } from './problem.js'

const APP = fileURLToPath(new URL('../app', import.meta.url))
const SITE = fileURLToPath(new URL('../docs', import.meta.url))

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
}

// `patience` is how many seconds one check waits for the person to decide.
export function createApp({ store, oneclaw, approveUrl, suggestedSite = '', demo = false, patience = 25 }) {
  function view({ people, statement, approvalId, ...batch }) {
    const { site } = store.issuer()
    const cancelled = store.cancelled()
    return {
      ...batch,
      approveUrl,
      people: people.map(({ name, salt, code }) => ({
        name, code, link: makeLink(site, batch.id, { name, salt }), cancelled: cancelled.includes(code),
      })),
    }
  }

  function find(id) {
    const batch = store.batch(id)
    if (!batch) throw new Problem('There is no such batch.', 404)
    return batch
  }

  function needKey() {
    if (!oneclaw) throw new Problem('Add your 1claw agent key to .env first, then restart the app.')
  }

  // Are this batch and its cancellations already on the public site?
  async function isLive({ id, people }) {
    const { site } = store.issuer()
    const load = path => fetch(`${site}${path}?${Date.now()}`, { signal: AbortSignal.timeout(8000) })
      .then(response => response.ok ? response.json() : null, () => null)
    const cancelled = store.cancelled().filter(code => people.some(person => person.code === code))
    const [published, publicList] = await Promise.all([load(`batches/${id}.json`), cancelled.length ? load('cancelled.json') : []])
    return Boolean(published) && cancelled.every(code => publicList?.includes(code))
  }

  const actions = {
    'GET /state': () => ({
      demo,
      ready: Boolean(oneclaw),
      suggestedSite,
      issuer: store.issuer(),
      batches: store.batches().map(({ id, state, title, date, people }) => ({ id, state, title, date, count: people.length })),
    }),

    'PUT /issuer': (_, body) => {
      store.saveIssuer(readIssuer(body))
      return { issuer: store.issuer() }
    },

    'POST /batches': async (_, body) => {
      needKey()
      const batch = await requestBatch(body, { issuer: store.issuer(), oneclaw })
      store.save(batch)
      return view(batch)
    },

    'GET /batches/:id': id => view(find(id)),
    'GET /batches/:id/live': async id => ({ live: await isLive(find(id)) }),

    'POST /batches/:id/check': async id => {
      needKey()
      return view(await updateBatch(find(id), { oneclaw, store, wait: patience }))
    },

    // The person may have decided a moment earlier, so ask 1claw what counts.
    'POST /batches/:id/withdraw': async id => {
      needKey()
      const batch = find(id)
      await oneclaw.withdraw(batch.approvalId)
      return view(await updateBatch(batch, { oneclaw, store, wait: 0 }))
    },

    'POST /batches/:id/cancel': (id, { code }) => {
      const batch = find(id)
      if (batch.state !== 'issued' || !batch.people.some(person => person.code === code)) {
        throw new Problem('There is no such certificate.', 404)
      }
      store.cancel(code)
      return view(batch)
    },
  }

  async function answer(request, response) {
    const { pathname } = new URL(request.url, 'http://localhost')
    if (!isLocal(request)) throw new Problem('This app only answers to the computer it runs on.', 403)

    if (pathname.startsWith('/api/')) {
      const [, id, step] = /^\/api\/batches\/([a-z0-9]{8})(?:\/([\w.]+))?$/.exec(pathname) ?? []
      if (step === 'links.csv') return sendLinks(response, view(find(id)))
      const route = id ? `/batches/:id${step ? `/${step}` : ''}` : pathname.slice('/api'.length)
      const action = actions[`${request.method} ${route}`]
      if (!action) throw new Problem('Not found.', 404)
      const body = request.headers['content-type'] === 'application/json' ? await json(request) : {}
      const result = JSON.stringify(await (id ? action(id, body) : action(null, body)))
      return response.writeHead(200, { 'content-type': TYPES['.json'] }).end(result)
    }
    if (pathname === '/check') return response.writeHead(302, { location: '/check/' }).end()
    if (!pathname.startsWith('/check/')) return sendFile(response, APP, pathname)

    // In the demo, the published files live outside docs/.
    const path = pathname.slice('/check'.length)
    return sendFile(response, path.endsWith('.json') ? store.publicDir : SITE, path)
  }

  return createServer(async (request, response) => {
    response.setHeader('x-frame-options', 'DENY')
    response.setHeader('cache-control', 'no-store')
    try {
      await answer(request, response)
    } catch (error) {
      if (!(error instanceof Problem)) console.error(error)
      const [status, message] = error instanceof Problem ? [error.status, error.message] : [500, 'Something went wrong. The terminal has the details.']
      response.writeHead(status, { 'content-type': TYPES['.json'] }).end(JSON.stringify({ error: message }))
    }
  })
}

// Pages from other sites run in the same browser, so check who is asking.
function isLocal({ headers, socket }) {
  const own = [`localhost:${socket.localPort}`, `127.0.0.1:${socket.localPort}`]
  return own.includes(headers.host) && (!headers.origin || own.some(host => headers.origin === `http://${host}`))
}

async function sendFile(response, folder, path) {
  const file = join(folder, path.endsWith('/') ? `${path}index.html` : path)
  const type = TYPES[extname(file)]
  const content = type && file.startsWith(folder + sep) && await readFile(file).catch(() => null)
  if (!content) throw new Problem('Not found.', 404)
  response.writeHead(200, { 'content-type': type }).end(content)
}

// Excel needs the invisible mark at the start to show letters like ș and ț.
function sendLinks(response, { title, people }) {
  const cell = text => `"${text.replaceAll('"', '""')}"`
  const rows = people.filter(person => !person.cancelled).map(({ name, link }) => `${cell(name)},${cell(link)}`)
  response.writeHead(200, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${title}.csv`)}`,
  }).end(`\ufeff"Name","Link"\r\n${rows.join('\r\n')}\r\n`)
}
