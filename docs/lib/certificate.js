// Draws a certificate like an engineering drawing: frame, zone marks, a title
// block, and the length of the workshop as the measurement under the name.
import { encode } from '../vendor/uqr.js'
import { drawPath, el } from './el.js'

const TEXT = {
  en: {
    kind: 'Certificate of participation',
    given: 'This certifies that',
    took: 'took part in',
    organiser: 'Organiser',
    date: 'Date',
    signer: 'For the organiser',
    number: 'Certificate no.',
    scan: 'Check it at',
    hours: { one: 'hour', other: 'hours' },
  },
  ro: {
    kind: 'Diplomă de participare',
    given: 'Se acordă',
    took: 'pentru participarea la',
    organiser: 'Organizator',
    date: 'Data',
    signer: 'Din partea organizatorului',
    number: 'Diploma nr.',
    scan: 'Verific-o la',
    hours: { one: 'oră', few: 'ore', other: 'de ore' },
  },
}

export function formatDate(date, language) {
  return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : language, { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(date))
}

export function formatHours(hours, language) {
  const words = TEXT[language].hours
  return `${new Intl.NumberFormat(language).format(hours)} ${words[new Intl.PluralRules(language).select(hours)] ?? words.other}`
}

export function drawCertificate({ batch, name, number, link }) {
  const { language, title, date, hours, issuer, signer, role } = batch
  const text = TEXT[language]
  const { host, pathname } = new URL(link)

  const sheet = el('article', { class: 'sheet', lang: language },
    el('div', { class: 'sheet-page' },
      zones('top', '123456'),
      zones('left', 'ABCD'),
      el('div', { class: 'sheet-frame' },
        el('img', { class: 'sheet-part', src: new URL('part.svg', import.meta.url), alt: '' }),
        el('div', { class: 'sheet-text' },
          el('p', { class: 'sheet-kind' }, text.kind),
          el('p', {}, text.given),
          el('div', { class: 'sheet-measured' },
            el('h2', { class: 'sheet-name' }, name),
            el('p', { class: 'sheet-length' }, hours && el('span', {}, formatHours(hours, language)))),
          el('p', {}, text.took),
          el('p', { class: 'sheet-title' }, title)),
        el('div', { class: 'sheet-block' },
          cell('organiser', text.organiser, issuer),
          cell('date', text.date, formatDate(date, language)),
          cell('signer', text.signer, signer, role && el('span', {}, role)),
          el('div', { class: 'sheet-cell sheet-qr' }, qrCode(link)),
          cell('number', text.number, number),
          cell('address', text.scan, `${host}${pathname}`.replace(/\/$/, '')))),
      zones('right', 'ABCD'),
      zones('bottom', '123456')))

  // Long names and titles get smaller letters. The numbers are percentages of the sheet's width.
  sheet.style.setProperty('--name-size', Math.max(4.4, Math.min(8.2, 136 / name.length)))
  sheet.style.setProperty('--title-size', Math.max(2.7, Math.min(4.2, 150 / title.length)))
  return sheet
}

function zones(side, marks) {
  return el('div', { class: `sheet-zones sheet-${side}`, 'aria-hidden': 'true' }, [...marks].map(mark => el('span', {}, mark)))
}

function cell(name, label, value, more) {
  return el('div', { class: `sheet-cell sheet-${name}` }, el('small', {}, label), el('strong', {}, value), more)
}

function qrCode(link) {
  const { data, size } = encode(link, { ecc: 'M', border: 0 })
  const squares = data.flatMap((row, y) => row.map((dark, x) => dark ? `M${x} ${y}h1v1h-1z` : ''))
  return drawPath(size, squares.join(''), { role: 'img', 'aria-label': 'QR code', 'shape-rendering': 'crispEdges' })
}
