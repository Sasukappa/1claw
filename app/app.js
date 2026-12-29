import { drawCertificate, formatDate } from '/check/lib/certificate.js'
import { el } from '/check/lib/el.js'
import { makeLink, shortCode } from '/check/lib/proof.js'
import { parseNames, repeatedNames } from './names.js'

const main = document.querySelector('main')
const mat = document.querySelector('.mat')

const STATES = {
  waiting: 'Waiting for approval',
  issued: 'Issued',
  rejected: 'Rejected',
  expired: 'Expired',
  cancelled: 'Withdrawn',
}

let state
let page = new AbortController() // aborted when the person moves to another page

async function api(method, path, body) {
  const response = await fetch(`/api${path}`, {
    method,
    headers: body && { 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  }).catch(() => {
    throw new Error("The app isn't running any more. Start it again in the terminal.")
  })
  const reply = await response.json()
  if (!response.ok) throw new Error(reply.error)
  return reply
}

/* Pages */

const pages = [
  [/^#\/batch\/([a-z0-9]{8})$/, showBatch],
  [/^#\/new$/, showForm],
  [/^#\/organiser$/, showOrganiser],
  [/^/, showList],
]

async function open() {
  page.abort()
  page = new AbortController()
  try {
    state = await api('GET', '/state')
    document.querySelector('.demo').hidden = !state.demo
    const path = state.issuer.name ? location.hash : '#/organiser'
    const [pattern, show] = pages.find(([pattern]) => pattern.test(path))
    await show(...pattern.exec(path).slice(1))
  } catch (error) {
    main.replaceChildren(el('h1', {}, "That didn't work"), problem(error))
  }
  const title = main.querySelector('h1')
  title.tabIndex = -1
  title.focus({ preventScroll: true })
}

function showList() {
  showSample()
  main.replaceChildren(
    el('h1', {}, 'Batches'),
    el('p', {}, 'A batch is the certificates for one workshop. You approve each batch once, in 1claw.'),
    el('a', { class: 'button primary', href: '#/new' }, 'New batch'),
    state.batches.length
      ? el('ul', { class: 'batches' }, state.batches.map(({ id, title, date, count, state }) =>
        el('li', {}, el('a', { href: `#/batch/${id}` },
          el('strong', {}, title),
          el('span', {}, `${formatDate(date, 'en')}, ${plural(count, 'certificate')}`),
          el('span', { class: `state ${state}` }, STATES[state])))))
      : el('p', { class: 'quiet' }, 'No batches yet.'))
}

function showOrganiser() {
  const { issuer, suggestedSite, ready } = state
  showSample()
  const form = el('form', { submit: event => submit(event, async values => {
    await api('PUT', '/issuer', values)
    location.hash === '#/' ? open() : location.hash = '#/'
  }) },
    field('Name on the certificates', el('input', { name: 'name', required: true, maxlength: 80, value: issuer.name, placeholder: 'Example Robotics Club' })),
    field('Address of your check page', el('input', { name: 'site', type: 'url', required: true, value: issuer.site || suggestedSite, placeholder: 'https://you.github.io/repository/' }),
      'The QR codes point here. Printed certificates keep the old address if you change it later.'),
    el('button', { class: 'primary' }, 'Save'))
  form.addEventListener('input', () => showSample(form.elements.name.value))
  main.replaceChildren(el('h1', {}, 'Who issues the certificates?'), form, ready ? el('p', { class: 'quiet' }, '1claw key found.') : connectHelp())
}

function connectHelp() {
  return el('section', { class: 'notice' },
    el('h2', {}, 'Connect 1claw'),
    el('ol', {},
      el('li', {}, 'Create a free account at ', el('a', { href: 'https://1claw.co', target: '_blank' }, '1claw.co'), '.'),
      el('li', {}, 'In its dashboard, open Agents, choose New Agent and keep the default settings. Copy the key at the end: it starts with ', el('code', {}, 'ocv_'), ' and is shown only once.'),
      el('li', {}, 'Copy ', el('code', {}, '.env.example'), ' to ', el('code', {}, '.env'), ', paste the key after ', el('code', {}, 'ONECLAW_AGENT_KEY='), ' and restart the app.')))
}

/* New batch */

// The form is kept in this browser until the batch is sent, in case the tab closes.
const draft = {
  read: () => JSON.parse(localStorage.getItem('form') ?? '{}'),
  write: values => localStorage.setItem('form', JSON.stringify(values)),
}

function showForm() {
  const saved = { language: 'en', date: new Date().toLocaleDateString('sv'), ...draft.read() }
  const count = el('small', { role: 'status' })
  const send = el('button', { class: 'primary', disabled: !state.ready }, 'Ask for approval')
  let shown = 0

  const form = el('form', { submit: event => submit(event, async values => {
    const { id } = await api('POST', '/batches', values)
    draft.write({ ...values, title: '', hours: '', names: '' })
    location.hash = `#/batch/${id}`
  }) },
    field('Workshop', el('input', { name: 'title', required: true, maxlength: 80, value: saved.title, placeholder: 'Git workshop' })),
    el('div', { class: 'row' },
      field('Date', el('input', { name: 'date', type: 'date', required: true, value: saved.date })),
      field('Hours (optional)', el('input', { name: 'hours', inputmode: 'decimal', value: saved.hours, placeholder: '3' }))),
    el('div', { class: 'row' },
      field('Who signs', el('input', { name: 'signer', required: true, maxlength: 80, value: saved.signer, placeholder: 'Mara Ionescu' })),
      field('Their role (optional)', el('input', { name: 'role', maxlength: 80, value: saved.role, placeholder: 'Trainer' }))),
    el('fieldset', {},
      el('legend', {}, 'Certificate language'),
      [['en', 'English'], ['ro', 'Română']].map(([value, label]) =>
        el('label', {}, el('input', { type: 'radio', name: 'language', value, checked: saved.language === value }), label))),
    field('Participants', el('textarea', { name: 'names', required: true, rows: 9, placeholder: 'One name per line. You can paste from a spreadsheet.' }, saved.names ?? ''), count),
    send,
    el('p', { class: 'quiet' }, "Participants' names aren't sent to 1claw. It sees the workshop, the date, the organiser and the number of certificates."))

  function refresh() {
    const values = Object.fromEntries(new FormData(form))
    const names = parseNames(values.names)
    const repeated = repeatedNames(names)
    count.textContent = plural(names.length, 'name') + (repeated.length ? `. Listed more than once: ${repeated.join(', ')}` : '')
    shown = Math.max(0, Math.min(shown, names.length - 1))
    showSheet({ ...values, issuer: state.issuer.name }, { name: names[shown] },
      names.length > 1 && pager(shown, names.length, next => { shown = next; refresh() }))
    draft.write(values)
  }
  form.addEventListener('input', refresh)
  main.replaceChildren(el('h1', {}, 'New batch'), state.ready ? '' : connectHelp(), form)
  refresh()
}

/* One batch */

async function showBatch(id) {
  const batch = await api('GET', `/batches/${id}`)
  const parts = { waiting: waitingParts, issued: issuedParts }[batch.state] ?? closedParts
  showSheet(batch, batch.people[0])
  main.replaceChildren(...parts(batch))
}

function waitingParts(batch) {
  const { id, title, people, listCode, approveUrl, expiresAt } = batch
  const { signal } = page
  const note = el('p', { role: 'status' })
  const again = el('button', { type: 'button', hidden: true, click: () => look(8) }, 'Check now')

  // Each look can take 25 seconds and uses one 1claw call. The Free plan has
  // 100 a month, so stop after a few and never ask in quick succession.
  async function look(times) {
    again.hidden = true
    note.textContent = 'Waiting for your answer in 1claw…'
    try {
      while (times--) {
        const pause = new Promise(resolve => setTimeout(resolve, 20_000))
        const { state } = await api('POST', `/batches/${id}/check`)
        if (signal.aborted) return
        if (state !== 'waiting') return open()
        if (times) await pause
        if (signal.aborted) return
      }
      note.textContent = 'Paused, to save your monthly 1claw calls.'
    } catch (error) {
      note.textContent = error.message
    }
    again.hidden = false
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !again.hidden) look(1)
  }, { signal })
  look(8)

  return [
    el('h1', {}, 'Waiting for your approval'),
    el('p', {}, `Open 1claw and approve “Issue ${plural(people.length, 'certificate')}: ${title}”.`),
    el('div', { class: 'code' },
      el('span', {}, 'List code'),
      el('strong', {}, listCode),
      el('span', {}, 'Approve only if 1claw shows the same code.')),
    el('a', { class: 'button primary', href: approveUrl, target: '_blank' }, 'Open 1claw'),
    note,
    again,
    el('p', { class: 'quiet' }, `The request expires on ${formatTime(expiresAt)}.`),
    action('Withdraw the request', async () => { await api('POST', `/batches/${id}/withdraw`); open() }),
  ]
}

function closedParts(batch) {
  const reasons = {
    rejected: 'The request was rejected in 1claw, so nothing was issued.',
    expired: 'Nobody answered the request in time, so nothing was issued.',
    cancelled: 'You withdrew the request before it was approved.',
  }
  return [
    el('h1', {}, STATES[batch.state]),
    el('p', {}, reasons[batch.state]),
    el('button', { type: 'button', class: 'primary', click: () => {
      const { title, date, hours, signer, role, language, people } = batch
      draft.write({ title, date, hours: hours ?? '', signer, role, language, names: people.map(person => person.name).join('\n') })
      location.hash = '#/new'
    } }, 'Edit and ask again'),
  ]
}

function issuedParts(batch) {
  const valid = batch.people.filter(person => !person.cancelled)
  return [
    el('h1', {}, `${plural(batch.people.length, 'certificate')} issued`),
    el('p', {}, `${batch.title}. Approved in 1claw on ${formatTime(batch.approvedAt)}.`),
    publishing(batch),
    el('div', { class: 'actions' },
      action('Print all', () => print(batch, valid)),
      el('a', { class: 'button', href: `/api/batches/${batch.id}/links.csv` }, 'Download links')),
    el('ul', { class: 'people' }, batch.people.map(person => personRow(batch, person))),
  ]
}

function publishing({ id }) {
  const box = el('section', { class: 'notice', 'aria-live': 'polite' }, el('p', {}, 'Looking at your check page…'))
  const commands = 'git add docs\ngit commit -m "Publish certificates"\ngit push'
  async function look() {
    const { live } = await api('GET', `/batches/${id}/live`)
    box.classList.toggle('done', live)
    box.replaceChildren(...live
      ? [el('h2', {}, 'On the check page'), el('p', {}, 'You can send the links now.')]
      : [
          el('h2', {}, 'Not on the check page yet'),
          el('p', {}, 'Publish it before you send the links. GitHub Pages needs a minute or two after the push.'),
          el('pre', {}, commands),
          el('div', { class: 'actions' }, copyButton('Copy commands', commands), action('Look again', look)),
        ])
  }
  look().catch(error => box.replaceChildren(problem(error)))
  return box
}

function personRow(batch, person) {
  return el('li', { class: person.cancelled && 'cancelled' },
    el('button', { type: 'button', class: 'name', click: () => showSheet(batch, person) }, person.name),
    person.cancelled
      ? el('span', { class: 'quiet' }, 'Cancelled')
      : [
          // The local copy of the check page works before anything is published.
          el('a', { class: 'button', href: `/check/${new URL(person.link).hash}`, target: '_blank', 'aria-label': `Open ${person.name}'s certificate` }, 'Open'),
          copyButton('Copy link', person.link),
          action('Cancel', async () => {
            if (!confirm(`Cancel ${person.name}'s certificate? The check page will say it was cancelled, and you can't undo this here.`)) return
            await api('POST', `/batches/${batch.id}/cancel`, { code: person.code })
            open()
          }),
        ])
}

/* Preview and print */

function certificateOf(batch, { name, link, code }) {
  const hours = Number(String(batch.hours ?? '').replace(',', '.'))
  return drawCertificate({
    batch: {
      ...batch,
      title: batch.title || 'Workshop name',
      date: batch.date || new Date().toLocaleDateString('sv'),
      hours: hours > 0 ? hours : null,
      signer: batch.signer || 'Who signs',
    },
    name: name || 'Participant name',
    number: code ? shortCode(code) : '0000-0000',
    link: link ?? makeLink(state.issuer.site || 'https://example.org/', '00000000', { name: 'Participant name', salt: '0'.repeat(22) }),
  })
}

function showSheet(batch, person, footer) {
  mat.replaceChildren(certificateOf(batch, person), footer || '')
}

function showSample(issuer = state.issuer.name) {
  showSheet({ issuer: issuer || 'Organiser', language: 'en', hours: 3 }, {})
}

async function print(batch, people) {
  const sheets = document.querySelector('#print')
  sheets.replaceChildren(...people.map(person => certificateOf(batch, person)))
  await Promise.all([document.fonts.ready, ...Array.from(sheets.querySelectorAll('img'), image => image.decode())])
  addEventListener('afterprint', () => sheets.replaceChildren(), { once: true })
  window.print()
}

/* Small pieces */

function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

function formatTime(time) {
  return new Date(time).toLocaleString('en-GB', { dateStyle: 'long', timeStyle: 'short' })
}

function field(label, input, hint) {
  input.id = `field-${input.name}`
  return el('div', { class: 'field' }, el('label', { for: input.id }, label), input, typeof hint === 'string' ? el('small', {}, hint) : hint)
}

function problem(error) {
  return el('p', { class: 'problem', role: 'alert' }, error.message)
}

function pager(shown, total, go) {
  return el('div', { class: 'pager' },
    el('button', { type: 'button', disabled: shown === 0, click: () => go(shown - 1) }, 'Previous'),
    el('span', {}, `${shown + 1} of ${total}`),
    el('button', { type: 'button', disabled: shown === total - 1, click: () => go(shown + 1) }, 'Next'))
}

// A button that shows its own errors and can't be pressed twice.
function action(label, run) {
  const button = el('button', { type: 'button', click: async () => {
    button.disabled = true
    document.querySelector('.problem')?.remove()
    try {
      await run()
    } catch (error) {
      button.after(problem(error))
    }
    button.disabled = false
  } }, label)
  return button
}

function copyButton(label, text) {
  const button = action(label, async () => {
    await navigator.clipboard.writeText(text)
    button.textContent = 'Copied'
    setTimeout(() => { button.textContent = label }, 1500)
  })
  return button
}

async function submit(event, run) {
  event.preventDefault()
  const form = event.target
  const button = form.querySelector('button.primary')
  form.querySelector('.problem')?.remove()
  button.disabled = true
  try {
    await run(Object.fromEntries(new FormData(form)))
  } catch (error) {
    button.before(problem(error))
    button.disabled = false
  }
}

addEventListener('hashchange', () => { scrollTo(0, 0); open() })
open()
