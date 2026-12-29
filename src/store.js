// Plain JSON files. Names stay in the private folder. The public folder, which
// becomes the website, only gets fingerprints, receipts and the organiser.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const read = (file, otherwise) => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : otherwise

// Goes through a temporary file, so a crash can't leave half a file behind.
function write(file, value, mode = 0o644) {
  writeFileSync(`${file}.tmp`, `${JSON.stringify(value, null, 2)}\n`, { mode })
  renameSync(`${file}.tmp`, file)
}

export function openStore({ privateDir, publicDir }) {
  mkdirSync(privateDir, { recursive: true })
  mkdirSync(join(publicDir, 'batches'), { recursive: true })

  const own = id => join(privateDir, `${id}.json`)
  const site = name => join(publicDir, name)

  const store = {
    publicDir,

    batch: id => read(own(id)),
    batches: () => readdirSync(privateDir)
      .filter(name => name.endsWith('.json'))
      .map(name => read(join(privateDir, name)))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    save: batch => write(own(batch.id), batch, 0o600),

    issuer: () => read(site('issuer.json'), { name: '', site: '', org_ids: [] }),
    saveIssuer: changes => write(site('issuer.json'), { ...store.issuer(), ...changes }),

    // The check page only trusts the 1claw accounts listed in issuer.json.
    publish({ id, statement }, { receipt, orgId, keys }) {
      const issuer = store.issuer()
      if (!issuer.org_ids.includes(orgId)) store.saveIssuer({ org_ids: [...issuer.org_ids, orgId] })
      const older = read(site('keys.json'), { keys: [] }).keys.filter(old => !keys.some(key => key.kid === old.kid))
      write(site('keys.json'), { keys: [...older, ...keys] })
      write(site('cancelled.json'), store.cancelled())
      write(site(join('batches', `${id}.json`)), { statement, receipt })
    },

    cancelled: () => read(site('cancelled.json'), []),
    cancel: code => write(site('cancelled.json'), [...new Set([...store.cancelled(), code])]),
  }
  return store
}
