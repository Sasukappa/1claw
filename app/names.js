// One name per line. Lists are often copied from a spreadsheet or numbered by
// hand, so numbering, extra columns' tabs and email addresses are dropped.
export function parseNames(text) {
  return text.split(/\r?\n/)
    .map(line => line
      .replace(/\S+@\S+/g, ' ')
      .replace(/^\s*(\d+[.)]?|[-•*])\s+/, '')
      .replace(/\s+/g, ' ')
      .trim()
      .normalize('NFC'))
    .filter(Boolean)
}

export function repeatedNames(names) {
  const seen = new Map()
  for (const name of names) {
    const key = name.toLowerCase()
    seen.set(key, [...(seen.get(key) ?? []), name])
  }
  return [...seen.values()].filter(same => same.length > 1).map(([first]) => first)
}
