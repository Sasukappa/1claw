// How a certificate proves itself. Shared by the check page, the app and the tests.

export const ACTION = 'certificates.issue'

const encode = text => new TextEncoder().encode(text)
const decode = bytes => new TextDecoder('utf-8', { fatal: true }).decode(bytes)

export function toBase64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

export function fromBase64url(text) {
  return Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), char => char.charCodeAt(0))
}

export async function sha256(text) {
  return toBase64url(new Uint8Array(await crypto.subtle.digest('SHA-256', encode(text))))
}

// The public batch file lists these instead of names. Without the random salt,
// anyone could try names until one matched.
export function fingerprint({ name, salt }) {
  return sha256(JSON.stringify([name, salt]))
}

// The start of a hash, short enough to compare by eye: 7F3A-91C2.
export function shortCode(hash) {
  const hex = Array.from(fromBase64url(hash).slice(0, 4), byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 4)}-${hex.slice(4)}`.toUpperCase()
}

// The name goes after the #, which browsers never send to the server.
export function makeLink(site, batchId, { name, salt }) {
  return `${site}#${batchId}.${salt}.${toBase64url(encode(name))}`
}

export function readLink(link) {
  const match = /#([a-z0-9]{8})\.([\w-]+)\.([\w-]+)$/.exec(link)
  if (!match) return null
  const [, batchId, salt, name] = match
  try {
    return { batchId, person: { name: decode(fromBase64url(name)), salt } }
  } catch {
    return null // cut off or edited
  }
}

// Returns what 1claw signed, or throws if the signature isn't 1claw's.
// Format: https://docs.1claw.co/docs/treasury/approval-receipts
export async function readReceipt(receipt, keys) {
  const parts = receipt.split('.')
  if (parts.length !== 3) throw new Error('not a receipt')
  const [header, payload, signature] = parts
  const { alg, typ, kid } = JSON.parse(decode(fromBase64url(header)))
  const key = keys.find(key => key.kid === kid)
  if (alg !== 'EdDSA' || typ !== '1claw-approval-receipt+jwt' || !key) throw new Error('unknown receipt type or key')

  // A key's id is the hash of the key, so a different key can't borrow it.
  if (kid !== await sha256(`{"crv":"Ed25519","kty":"OKP","x":"${key.x}"}`)) throw new Error('key and id do not match')

  const publicKey = await crypto.subtle.importKey('jwk', { kty: 'OKP', crv: 'Ed25519', x: key.x }, 'Ed25519', false, ['verify'])
  const valid = await crypto.subtle.verify('Ed25519', publicKey, fromBase64url(signature), encode(`${header}.${payload}`))
  if (!valid) throw new Error('bad signature')
  return JSON.parse(decode(fromBase64url(payload)))
}

// Returns the approval if a person approved exactly this statement.
export async function readApproval({ statement, receipt }, keys) {
  const approval = await readReceipt(receipt, keys)
  const matches = approval.v === 1
    && approval.action === ACTION
    && approval.decision === 'approved'
    && approval.target_id === JSON.parse(statement).id
    && approval.challenge === await sha256(statement)
  if (!matches) throw new Error('this approval is for something else')
  return approval
}

// verdict: genuine, cancelled, changed (the name isn't on the approved list)
// or unapproved (nobody we trust approved the list).
export async function checkCertificate({ published, batchId, person, issuer, keys, cancelled }) {
  let approval, batch
  try {
    approval = await readApproval(published, keys)
    batch = JSON.parse(published.statement)
  } catch (error) {
    if (error.name === 'NotSupportedError') throw error // the browser can't check signatures at all
    return { verdict: 'unapproved' }
  }
  if (batch.id !== batchId || !issuer.org_ids.includes(approval.org_id)) return { verdict: 'unapproved' }

  const code = await fingerprint(person)
  if (!batch.fingerprints.includes(code)) return { verdict: 'changed' }
  return { verdict: cancelled.includes(code) ? 'cancelled' : 'genuine', batch, approval, code }
}
