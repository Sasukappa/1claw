import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkCertificate, fingerprint, makeLink, readLink, sha256, shortCode } from '../docs/lib/proof.js'
import { makeKey, signReceipt } from '../src/fake-1claw.js'

const ORG = '3f0c1f5e-0000-4000-8000-000000000001'
const ana = { name: 'Ana Pop', salt: 'c2FsdC1mb3ItYW5h' }
const stefan = { name: 'Ștefan Țăranu', salt: 'c2FsdC1mb3Itc3RlZmFu' }
const key = await makeKey()

async function publish({ statement = {}, approval = {}, signedBy = key } = {}) {
  const text = JSON.stringify({
    v: 1,
    id: 'abcd1234',
    issuer: 'Example Robotics Club',
    title: 'Git workshop',
    date: '2026-12-16',
    hours: 3,
    signer: 'Mara Ionescu',
    role: 'Trainer',
    language: 'en',
    fingerprints: [await fingerprint(ana), await fingerprint(stefan)],
    ...statement,
  })
  const receipt = signReceipt(signedBy, {
    v: 1,
    org_id: ORG,
    action: 'certificates.issue',
    target_id: 'abcd1234',
    challenge: await sha256(text),
    decision: 'approved',
    decided_at: '2026-12-16T17:23:00Z',
    auth_method: 'passkey',
    ...approval,
  })
  return { statement: text, receipt }
}

async function verdict({ published, person = ana, orgs = [ORG], keys = [key.public], cancelled = [] } = {}) {
  published ??= await publish()
  const result = await checkCertificate({
    published, person, keys, cancelled, batchId: 'abcd1234', issuer: { org_ids: orgs },
  })
  return result.verdict
}

test('a link carries the batch and the name, diacritics included', () => {
  const link = makeLink('https://example.org/check/', 'abcd1234', stefan)
  assert.deepEqual(readLink(link), { batchId: 'abcd1234', person: stefan })
  assert.ok(new URL(link).pathname === '/check/' && !link.split('#')[0].includes('tefan'))
})

test('broken links are not certificates', () => {
  for (const link of ['', 'https://example.org/', '#abcd1234', '#abcd1234.', '#abcd1234.!!!', '#abcd1234.salt', '#abcd1234.salt.', '#abcd1234.salt._w', '#../../x.salt.QW5h']) {
    assert.equal(readLink(link), null, link)
  }
})

test('an approved certificate is genuine', async () => {
  assert.equal(await verdict(), 'genuine')
  assert.equal(await verdict({ person: stefan }), 'genuine')
})

test('changing the name is noticed', async () => {
  assert.equal(await verdict({ person: { ...ana, name: 'Ana Popa' } }), 'changed')
  assert.equal(await verdict({ person: { ...ana, salt: 'other' } }), 'changed')
})

test('changing the approved batch is noticed', async () => {
  const published = await publish()
  for (const [from, to] of [['Git workshop', 'Rust workshop'], ['"hours":3', '"hours":30']]) {
    assert.equal(await verdict({ published: { ...published, statement: published.statement.replace(from, to) } }), 'unapproved')
  }
})

test('only a real approval of this batch counts', async () => {
  for (const approval of [
    { decision: 'rejected' },
    { action: 'refund.create' },
    { target_id: 'zzzz9999' },
    { challenge: null },
    { org_id: 'someone-else' },
    { v: 2 },
  ]) {
    assert.equal(await verdict({ published: await publish({ approval }) }), 'unapproved', JSON.stringify(approval))
  }
})

test('receipts signed by anyone else are refused', async () => {
  const stranger = await makeKey()
  assert.equal(await verdict({ published: await publish({ signedBy: stranger }) }), 'unapproved')
  // The stranger's key hiding behind the id of the real one.
  const swapped = { ...stranger.public, kid: key.public.kid }
  const forged = await publish({ signedBy: { ...stranger, public: swapped } })
  assert.equal(await verdict({ published: forged, keys: [swapped] }), 'unapproved')
})

test('unsigned and damaged receipts are refused', async () => {
  const published = await publish()
  const [header, payload, signature] = published.receipt.split('.')
  const unsigned = Buffer.from(JSON.stringify({ alg: 'none', typ: '1claw-approval-receipt+jwt', kid: key.public.kid })).toString('base64url')
  for (const receipt of [`${unsigned}.${payload}.`, `${header}.${payload}`, `${header}.${payload}.${signature}.x`, `${header}.${payload}.AAAA`, '', null]) {
    assert.equal(await verdict({ published: { ...published, receipt } }), 'unapproved', String(receipt))
  }
})

test('a cancelled certificate says so', async () => {
  assert.equal(await verdict({ cancelled: [await fingerprint(ana)] }), 'cancelled')
  assert.equal(await verdict({ cancelled: [await fingerprint(ana)], person: stefan }), 'genuine')
})

test("1claw's published key matches its own id", async () => {
  // From https://docs.1claw.co/docs/treasury/approval-receipts
  const x = 'By_sWO6SXGY8ZFAK3gEjzsR3tABJC9xQtdoJa5ozPLg'
  assert.equal(await sha256(`{"crv":"Ed25519","kty":"OKP","x":"${x}"}`), 'iKmk-RvdPi6yLY43tgVPPCWVJmENctolui2Ui8UUe5o')
})

test('codes are short enough to compare by eye', async () => {
  assert.match(shortCode(await fingerprint(ana)), /^[0-9A-F]{4}-[0-9A-F]{4}$/)
})
