/** Placeholder emitted in place of a redacted credential value (strategy B). */
export const REDACTED_PLACEHOLDER = '<redacted>'

/**
 * Extract top-level credential keys from a flat YAML document (best-effort).
 * Nested/indented entries are skipped; they are re-evaluated when plaintext
 * export lands in a later phase.
 */
export function extractCredentialKeys(text: string): string[] {
  const keys: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('-')) continue
    if (/^\s/.test(line)) continue // indented = nested, not a top-level key
    const match = /^([A-Za-z_][\w.-]*)\s*:\s*(.*)$/.exec(line)
    if (match) keys.push(match[1])
  }
  return keys
}

/**
 * Parse a flat YAML document into key → value (best-effort, top-level keys
 * only). Values keep everything after the first `:` so colons in values are
 * preserved; surrounding quotes are stripped.
 */
export function parseCredentialValues(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#') || trimmed.startsWith('-')) continue
    if (/^\s/.test(line)) continue
    const idx = line.indexOf(':')
    if (idx < 0) continue
    const key = line.slice(0, idx).trim()
    const value = stripYamlScalar(line.slice(idx + 1).trim())
    if (key) out[key] = value
  }
  return out
}

function stripYamlScalar(v: string): string {
  const t = v.trim()
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1)
  return t
}
