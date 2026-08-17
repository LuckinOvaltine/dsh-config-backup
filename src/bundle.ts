import { readFile } from 'node:fs/promises'
import { relative } from 'node:path'
import type { InventoryResult } from './inventory.ts'
import { parseCredentialValues } from './redact.ts'
import { toPosix } from './fsutil.ts'

export const BUNDLE_FORMAT = 'dsh-config-backup'
export const BUNDLE_VERSION = 1

export type SectionKey = 'agentPresets' | 'skills' | 'instructions' | 'settings' | 'credentials' | 'profiles'

/** Which sections a bundle carries. `credentials` selects the credentials section. */
export type SectionSelection = Record<SectionKey, boolean>

export interface BundleFile {
  /** Target path relative to the DSH home (slash-normalized, no `..`). */
  path: string
  sha256: string
  size: number
  /** Base64-encoded file bytes (binary-safe). */
  content: string
}

export interface CredentialExport {
  mode: 'redacted' | 'plaintext'
  keys: string[]
  /** Present only when mode === 'plaintext'. */
  values?: Record<string, string>
}

export interface BundleSummary {
  agentPresets: number
  skills: number
  instructions: number
  settings: number
  profiles: string[]
  fileCount: number
}

export type PluginKind = 'link' | 'npm' | 'git' | 'unknown'

export type PluginOrigin = 'dependency' | 'insert'

export type PluginPortability = 'reinstall' | 'manual'

/** One installed plugin and how it can be restored on another machine. */
export interface PluginManifest {
  /** Package name, e.g. `dsh-config-backup`. */
  name: string
  /** Where the plugin is declared (profile dependency or cordis.patch.yml insert). */
  origin: PluginOrigin
  /** Source spec: `link:` path, semver range, or git/tarball URL. */
  source: string
  kind: PluginKind
  /** reinstall = resolvable from npm/git; manual = local `link:` and must be migrated. */
  portability: PluginPortability
  /** Absolute source dir for `link:` plugins (the folder to back up). */
  sourcePath?: string
  /** Why a manual plugin cannot be auto-restored, or a migration hint. */
  reason?: string
}

export interface ExportBundle {
  format: typeof BUNDLE_FORMAT
  version: number
  exportedAt: string
  sourceHome: string
  selection: SectionSelection
  credentials: CredentialExport
  files: BundleFile[]
  plugins: PluginManifest[]
  summary: BundleSummary
}

export interface SerializeOptions {
  inventory: InventoryResult
  selection: SectionSelection
  /** Explicit opt-in to embed plaintext credentials (strategy B: false by default). */
  includePlaintextCredentials?: boolean
  now?: Date
}

/** Read the selected sections' files and serialize a portable bundle (read-only). */
export async function serializeBundle(options: SerializeOptions): Promise<ExportBundle> {
  const { inventory, selection, includePlaintextCredentials = false, now = new Date() } = options
  const dshHome = inventory.dshHome
  const files: BundleFile[] = []

  const addFiles = async (manifests: { absPath: string; sha256: string; size: number }[]): Promise<void> => {
    for (const m of manifests) {
      const buf = await readFile(m.absPath)
      files.push({
        path: toPosix(relative(dshHome, m.absPath)),
        sha256: m.sha256,
        size: m.size,
        content: buf.toString('base64'),
      })
    }
  }

  if (selection.agentPresets) for (const p of inventory.agentPresets) await addFiles(p.files)
  if (selection.skills) for (const s of inventory.skills) await addFiles(s.files)
  if (selection.instructions) await addFiles(inventory.instructions)
  if (selection.settings && inventory.settings) await addFiles([inventory.settings])
  if (selection.profiles) for (const p of inventory.profiles) await addFiles(p.files)

  const credentials: CredentialExport = {
    mode: 'redacted',
    keys: inventory.credentials.entries.map((e) => e.key),
  }
  if (selection.credentials && includePlaintextCredentials && inventory.credentials.exists) {
    const text = await readFile(inventory.credentials.path, 'utf8')
    credentials.mode = 'plaintext'
    credentials.values = parseCredentialValues(text)
  }

  const summary: BundleSummary = {
    agentPresets: inventory.agentPresets.length,
    skills: inventory.skills.length,
    instructions: inventory.instructions.length,
    settings: inventory.settings ? 1 : 0,
    profiles: inventory.profiles.map((p) => p.name),
    fileCount: files.length,
  }

  return {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    exportedAt: now.toISOString(),
    sourceHome: dshHome,
    selection,
    credentials,
    files,
    plugins: inventory.plugins,
    summary,
  }
}

/** Assert a bundle file path is a safe relative path (no `..`, no absolute, no drive). */
export function assertSafeRelPath(p: string): string {
  if (typeof p !== 'string' || p.length === 0) throw new Error('invalid bundle file path')
  const normalized = p.replaceAll('\\', '/')
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) throw new Error(`unsafe path: ${p}`)
  const parts = normalized.split('/')
  if (parts.some((seg) => seg === '..' || seg === '.' || seg === '')) throw new Error(`unsafe path: ${p}`)
  return normalized
}

/** Validate an untrusted value as an export bundle; throws on any malformation. */
export function parseBundle(raw: unknown): ExportBundle {
  if (typeof raw !== 'object' || raw === null) throw new Error('invalid bundle: not an object')
  const b = raw as Record<string, unknown>
  if (b.format !== BUNDLE_FORMAT) throw new Error(`invalid bundle: unsupported format ${String(b.format)}`)
  if (b.version !== BUNDLE_VERSION) throw new Error(`invalid bundle: unsupported version ${String(b.version)}`)
  if (!Array.isArray(b.files)) throw new Error('invalid bundle: files is not an array')
  const files: BundleFile[] = b.files.map((f, i) => {
    const e = f as Record<string, unknown>
    const path = assertSafeRelPath(e.path as string)
    if (typeof e.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(e.sha256)) throw new Error(`invalid bundle: file ${i} bad sha256`)
    if (typeof e.content !== 'string') throw new Error(`invalid bundle: file ${i} bad content`)
    if (typeof e.size !== 'number' || e.size < 0) throw new Error(`invalid bundle: file ${i} bad size`)
    return { path, sha256: e.sha256, size: e.size, content: e.content }
  })
  const credentialsRaw = (b.credentials ?? {}) as Record<string, unknown>
  const credentials: CredentialExport = {
    mode: credentialsRaw.mode === 'plaintext' ? 'plaintext' : 'redacted',
    keys: Array.isArray(credentialsRaw.keys) ? (credentialsRaw.keys as string[]) : [],
  }
  if (credentials.mode === 'plaintext' && typeof credentialsRaw.values === 'object' && credentialsRaw.values !== null) {
    credentials.values = credentialsRaw.values as Record<string, string>
  }
  const pluginsRaw = Array.isArray(b.plugins) ? (b.plugins as unknown[]) : []
  const plugins: PluginManifest[] = pluginsRaw.map((p, i) => {
    const e = (p ?? {}) as Record<string, unknown>
    const kind: PluginKind = e.kind === 'link' || e.kind === 'npm' || e.kind === 'git' ? e.kind : 'unknown'
    const portability: PluginPortability =
      e.portability === 'reinstall' || e.portability === 'manual'
        ? e.portability
        : kind === 'npm' || kind === 'git'
          ? 'reinstall'
          : 'manual'
    return {
      name: typeof e.name === 'string' ? e.name : `plugin-${i}`,
      origin: e.origin === 'insert' ? 'insert' : 'dependency',
      source: typeof e.source === 'string' ? e.source : '',
      kind,
      portability,
      sourcePath: typeof e.sourcePath === 'string' ? e.sourcePath : undefined,
      reason: typeof e.reason === 'string' ? e.reason : undefined,
    }
  })
  return {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    exportedAt: typeof b.exportedAt === 'string' ? b.exportedAt : '',
    sourceHome: typeof b.sourceHome === 'string' ? b.sourceHome : '',
    selection: (b.selection ?? {}) as SectionSelection,
    credentials,
    files,
    plugins,
    summary: (b.summary ?? {}) as BundleSummary,
  }
}
