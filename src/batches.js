// A batch is one workshop's certificates. A person approves it as a whole.
import { randomBytes, randomInt } from 'node:crypto'
import { parseNames } from '../app/names.js'
import { ACTION, fingerprint, readApproval, sha256, shortCode } from '../docs/lib/proof.js'
import { Problem } from './problem.js'

const MOST_NAMES = 500
const LONGEST_NAME = 80

function readText(value, label, longest = 80) {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim().normalize('NFC')
  if (!text) throw new Problem(`${label} is missing.`)
  if (text.length > longest) throw new Problem(`${label} is too long. Keep it under ${longest} characters.`)
  return text
}

function readDate(value) {
  const date = new Date(`${value}T00:00:00Z`)
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new Problem('Pick a date.')
  return value
}

function readHours(value) {
  if (value == null || value === '') return null
  const hours = Number(String(value).replace(',', '.'))
  if (!(hours > 0 && hours <= 1000)) throw new Problem('Hours must be a number above 0, or empty.')
  return hours
}

function readNames(value) {
  const names = parseNames(String(value ?? ''))
  if (!names.length) throw new Problem('Add at least one name.')
  if (names.length > MOST_NAMES) throw new Problem(`That's ${names.length} names. Split them into batches of up to ${MOST_NAMES}.`)
  const long = names.find(name => name.length > LONGEST_NAME)
  if (long) throw new Problem(`“${long.slice(0, 30)}…” is too long to be one name. Put each name on its own line.`)
  return names
}

export function readIssuer({ name, site }) {
  let url
  try {
    url = new URL(site)
  } catch {
    throw new Problem('The check page address must be a full address, like https://example.org/check/.')
  }
  if (!/^https?:$/.test(url.protocol)) throw new Problem('The check page address must start with https://.')
  return { name: readText(name, "The organiser's name"), site: `${url.origin}${url.pathname.replace(/\/*$/, '/')}` }
}

export async function requestBatch(form, { issuer, oneclaw }) {
  if (!issuer.name || !issuer.site) throw new Problem('Fill in the organiser first.')
  if (!['en', 'ro'].includes(form.language)) throw new Problem('Pick a language.')
  const details = {
    title: readText(form.title, 'Workshop name'),
    date: readDate(form.date),
    hours: readHours(form.hours),
    signer: readText(form.signer, 'The name of who signs'),
    role: form.role ? readText(form.role, 'Their role') : '',
    language: form.language,
  }
  const people = await Promise.all(readNames(form.names).map(async name => {
    const person = { name, salt: randomBytes(16).toString('base64url') }
    return { ...person, code: await fingerprint(person) }
  }))

  const id = Array.from({ length: 8 }, () => randomInt(36).toString(36)).join('')
  // Kept as text, because the approval covers these exact characters.
  const statement = JSON.stringify({
    v: 1, id, issuer: issuer.name, ...details, fingerprints: people.map(person => person.code).sort(),
  })
  const challenge = await sha256(statement)
  const listCode = shortCode(challenge)

  const request = await oneclaw.requestApproval({
    action: ACTION,
    target_type: 'batch',
    target_id: id,
    summary: {
      title: `Issue ${people.length} ${people.length === 1 ? 'certificate' : 'certificates'}: ${details.title}`,
      body: `Approve only if the certificates app shows the same list code: ${listCode}.`,
      fields: [
        { label: 'List code', value: listCode },
        { label: 'Certificates', value: String(people.length) },
        { label: 'Workshop', value: details.title },
        { label: 'Date', value: details.date },
        { label: 'Organiser', value: issuer.name },
      ],
    },
    payload: { batch: id, certificates: people.length, workshop: details.title, date: details.date, list_code: listCode },
    challenge,
  })
  return {
    id,
    state: 'waiting',
    createdAt: new Date().toISOString(),
    issuer: issuer.name,
    ...details,
    people,
    statement,
    listCode,
    approvalId: request.id,
    expiresAt: request.expires_at,
  }
}

// Asks 1claw what the person decided, and publishes the batch if they approved.
export async function updateBatch(batch, { oneclaw, store, wait }) {
  if (batch.state !== 'waiting') return batch
  const { status, receipt } = await oneclaw.approvalStatus(batch.approvalId, wait)
  if (status === 'pending') return batch

  const updated = { ...batch, state: status }
  if (status === 'approved') {
    const keys = await oneclaw.receiptKeys()
    let approval
    try {
      approval = await readApproval({ statement: batch.statement, receipt }, keys)
    } catch {
      throw new Problem("1claw approved this batch, but its receipt doesn't match. Nothing was issued.", 502)
    }
    store.publish(batch, { receipt, keys, orgId: approval.org_id })
    Object.assign(updated, { state: 'issued', approvedAt: approval.decided_at, approvedWith: approval.auth_method })
  }
  store.save(updated)
  return updated
}
