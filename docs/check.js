import { drawCertificate, formatDate, formatHours } from './lib/certificate.js'
import { drawPath, el } from './lib/el.js'
import { checkCertificate, readLink, shortCode } from './lib/proof.js'
import { TEXT } from './text.js'

const LIVE_KEYS = 'https://api.1claw.co/.well-known/approval-receipt-keys.json'

const ICONS = {
  good: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20m-1.4 14.6L6 12l1.7-1.7 2.9 2.9 5.7-5.8L18 9.1z',
  bad: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20m5 13.3L15.3 17 12 13.7 8.7 17 7 15.3l3.3-3.3L7 8.7 8.7 7l3.3 3.3L15.3 7 17 8.7 13.7 12z',
  unsure: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20m-1.2 4h2.4v8h-2.4zm0 9.8h2.4V18h-2.4z',
}

const main = document.querySelector('main')

async function load(path) {
  const response = await fetch(path, { cache: 'no-cache' })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`${path}: ${response.status}`)
  return response.json()
}

// 1claw's own list counts. The saved copy is for when 1claw can't be reached,
// and for the demo, whose receipts 1claw never signed.
async function loadKeys({ demo }) {
  const live = demo ? null : await fetch(LIVE_KEYS, { signal: AbortSignal.timeout(5000) })
    .then(response => response.json())
    .catch(() => null)
  return live?.keys ?? (await load('keys.json')).keys
}

async function check({ batchId, person }) {
  const published = await load(`batches/${batchId}.json`)
  if (!published) return { verdict: 'unknown' }
  const [issuer, cancelled] = await Promise.all([load('issuer.json'), load('cancelled.json')])
  if (!issuer || !cancelled) throw new Error('part of the site is missing')
  const keys = await loadKeys(issuer)
  return { ...await checkCertificate({ published, batchId, person, issuer, keys, cancelled }), demo: issuer.demo }
}

async function open() {
  const browserText = TEXT[navigator.language.startsWith('ro') ? 'ro' : 'en']
  const { hash } = location
  if (hash.length < 2) return show(browserText, [el('h1', {}, browserText.title), linkForm(browserText)])

  show(browserText, [el('h1', {}, browserText.checking)])
  const link = readLink(hash)
  let result
  try {
    result = link ? await check(link) : { verdict: 'broken' }
  } catch (error) {
    result = { verdict: error.name === 'NotSupportedError' ? 'outdated' : 'offline' }
  }
  if (location.hash !== hash) return // another link was opened in the meantime

  // Nothing from the link is shown unless it was approved. Otherwise anyone
  // could write their own text on this page.
  const { verdict, batch, approval, code, demo } = result
  const text = batch ? TEXT[batch.language] : browserText
  const when = approval && new Date(approval.decided_at).toLocaleString(text.locale, { dateStyle: 'long', timeStyle: 'short' })
  const [title, explanation] = text.verdicts[verdict]
  const tone = { genuine: 'good', unknown: 'unsure', offline: 'unsure', outdated: 'unsure', broken: 'unsure' }[verdict] ?? 'bad'
  const parts = [
    demo && el('p', { class: 'demo' }, text.demo),
    el('div', { class: `verdict ${tone}` },
      drawPath(24, ICONS[tone], { 'aria-hidden': 'true' }),
      el('h1', {}, title),
      el('p', {}, fill(explanation, { issuer: batch?.issuer, when }))),
  ]
  if (verdict !== 'genuine') return show(text, [...parts, linkForm(text, text.another)])

  const { name } = link.person
  const number = shortCode(code)
  show(text, [
    ...parts,
    el('dl', {}, [
      [text.name, name],
      [text.workshop, batch.title],
      [text.date, formatDate(batch.date, batch.language)],
      batch.hours && [text.length, formatHours(batch.hours, batch.language)],
      [text.organiser, batch.issuer],
      [text.number, number],
    ].filter(Boolean).map(([label, value]) => el('div', {}, el('dt', {}, label), el('dd', {}, value)))),
    el('p', {}, fill(text.address, { host: location.host, issuer: batch.issuer })),
    el('button', { type: 'button', class: 'primary', click: () => print() }, text.print),
    el('details', {}, el('summary', {}, text.how), el('ol', {}, text.steps.map(step => el('li', {}, step)))),
    linkForm(text, text.another),
  ], drawCertificate({ batch, name, number, link: location.href }))
}

function show(text, parts, sheet) {
  document.documentElement.lang = text.locale.slice(0, 2)
  document.title = text.title
  main.className = sheet ? 'bench' : ''
  main.replaceChildren(
    el('div', { class: 'panel' }, parts),
    sheet ? el('div', { class: 'mat' }, sheet) : '')
  const title = main.querySelector('h1')
  title.tabIndex = -1
  title.focus({ preventScroll: true })
}

function linkForm(text, title) {
  return el('form', { submit: event => {
    event.preventDefault()
    const [hash] = /#\S*/.exec(event.target.elements.link.value) ?? ['#?'] // '#?' is never a certificate
    if (hash === location.hash) open()
    else location.hash = hash
  } },
    title && el('h2', {}, title),
    el('p', {}, text.intro),
    el('label', { for: 'link' }, text.link),
    el('input', { id: 'link', required: true, autocomplete: 'off', spellcheck: 'false' }),
    el('button', {}, text.check))
}

function fill(sentence, values) {
  return sentence.replace(/\{(\w+)\}/g, (_, name) => values[name])
}

addEventListener('hashchange', open)
open()
