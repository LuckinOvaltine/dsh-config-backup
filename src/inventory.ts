import { createHash } from 'node:crypto'
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { resolveDshHome } from './paths.ts'
import { extractCredentialKeys, REDACTED_PLACEHOLDER } from './redact.ts'
import type { PluginKind, PluginManifest } from './bundle.ts'

const FORMAT_VERSION = 1
const SKIP_DIRS = new Set(['node_modules', '.git'])

/** One file on the portable config surface: location, size, and content hash. */
export interface FileManifest {
  /** Slash-normalized path relative to its section root. */
  relPath: string
  absPath: string
  size: number
  sha256: string
}

export interface AgentPresetManifest {
  id: string
  root: string
  name?: string
  order?: number
  files: FileManifest[]
}

export interface SkillManifest {
  name: string
  files: FileManifest[]
}

export interface CredentialManifest {
  path: string
  exists: boolean
  /** Always true: the inventory never carries plaintext (strategy B). */
  redacted: boolean
  entries: { key: string; placeholder: string }[]
}

export type LinkPluginKind = 'link' | 'npm' | 'git' | 'unknown'

/** A profile dependency plus its re-resolvable source (link strategy a). */
export interface LinkPluginManifest {
  name: string
  source: string
  kind: LinkPluginKind
  resolved?: string
  resolvable: boolean
  warning?: string
}

export interface ProfileManifest {
  name: string
  root: string
  files: FileManifest[]
  bundles: string[]
  dependencies: Record<string, string>
  linkPlugins: LinkPluginManifest[]
}

export interface ExcludedPath {
  path: string
  reason: string
}

export interface InventoryResult {
  formatVersion: number
  exportedAt: string
  dshHome: string
  agentPresets: AgentPresetManifest[]
  skills: SkillManifest[]
  instructions: FileManifest[]
  settings: FileManifest | null
  credentials: CredentialManifest
  profiles: ProfileManifest[]
  plugins: PluginManifest[]
  excluded: ExcludedPath[]
}

export interface InventoryOptions {
  dshHome?: string
  now?: Date
}

/** Enumerate the portable DSH config surface into a JSON manifest (read-only). */
export async function inventory(options: InventoryOptions = {}): Promise<InventoryResult> {
  const dshHome = resolve(options.dshHome ?? resolveDshHome())
  const now = options.now ?? new Date()

  const [agentPresets, skills, instructions, settings, credentials, profiles] = await Promise.all([
    inventoryAgentPresets(dshHome),
    inventorySkills(dshHome),
    inventoryInstructions(dshHome),
    inventorySettings(dshHome),
    inventoryCredentials(dshHome),
    inventoryProfiles(dshHome),
  ])

  const plugins = await inventoryPlugins(profiles)

  return {
    formatVersion: FORMAT_VERSION,
    exportedAt: now.toISOString(),
    dshHome,
    agentPresets,
    skills,
    instructions,
    settings,
    credentials,
    profiles,
    plugins,
    excluded: listExcluded(dshHome, profiles),
  }
}

async function inventoryAgentPresets(dshHome: string): Promise<AgentPresetManifest[]> {
  const root = join(dshHome, '.agent-presets')
  if (!(await isDirectory(root))) return []
  const dirs = (await readdir(root, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && !SKIP_DIRS.has(e.name))
    .map((e) => e.name)
    .sort()

  const out: AgentPresetManifest[] = []
  for (const id of dirs) {
    const presetRoot = join(root, id)
    const files = await walkFiles(presetRoot)
    const presetYml = files.find((f) => f.relPath === 'preset.yml')
    let name: string | undefined
    let order: number | undefined
    if (presetYml) {
      try {
        const meta = parsePresetYml(await readFile(presetYml.absPath, 'utf8'))
        name = meta.name
        order = meta.order
      } catch {
        // malformed preset.yml: keep id only
      }
    }
    out.push({ id, root: presetRoot, name, order, files })
  }
  return out
}

async function inventorySkills(dshHome: string): Promise<SkillManifest[]> {
  const root = join(dshHome, 'skills')
  if (!(await isDirectory(root))) return []
  const dirs = (await readdir(root, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && !SKIP_DIRS.has(e.name))
    .map((e) => e.name)
    .sort()

  const out: SkillManifest[] = []
  for (const name of dirs) {
    out.push({ name, files: await walkFiles(join(root, name)) })
  }
  return out
}

async function inventoryInstructions(dshHome: string): Promise<FileManifest[]> {
  const out: FileManifest[] = []
  const agents = join(dshHome, 'AGENTS.md')
  if (await isFile(agents)) out.push(await fileManifest(agents, dshHome))
  const root = join(dshHome, 'instructions')
  if (await isDirectory(root)) out.push(...(await walkFiles(root, dshHome)))
  out.sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0))
  return out
}

async function inventorySettings(dshHome: string): Promise<FileManifest | null> {
  const p = join(dshHome, 'settings.yaml')
  if (await isFile(p)) return fileManifest(p, dshHome)
  return null
}

async function inventoryCredentials(dshHome: string): Promise<CredentialManifest> {
  const p = join(dshHome, '.credentials.yaml')
  if (!(await isFile(p))) return { path: p, exists: false, redacted: true, entries: [] }
  let entries: CredentialManifest['entries'] = []
  try {
    const text = await readFile(p, 'utf8')
    entries = extractCredentialKeys(text).map((key) => ({ key, placeholder: REDACTED_PLACEHOLDER }))
  } catch {
    // unreadable credentials file: report existence, no keys
  }
  return { path: p, exists: true, redacted: true, entries }
}

async function inventoryProfiles(dshHome: string): Promise<ProfileManifest[]> {
  const root = join(dshHome, 'profiles')
  if (!(await isDirectory(root))) return []
  const dirs = (await readdir(root, { withFileTypes: true }))
    .filter((e) => e.isDirectory() && !SKIP_DIRS.has(e.name))
    .map((e) => e.name)
    .sort()

  const out: ProfileManifest[] = []
  for (const name of dirs) {
    const profileRoot = join(root, name)
    const files = await walkFiles(profileRoot)
    const pkgFile = files.find((f) => f.relPath === 'package.json')
    let bundles: string[] = []
    let dependencies: Record<string, string> = {}
    let linkPlugins: LinkPluginManifest[] = []
    if (pkgFile) {
      try {
        const pkg = JSON.parse(await readFile(pkgFile.absPath, 'utf8')) as {
          dependencies?: Record<string, string>
          dsh?: { profile?: { bundles?: unknown } }
        }
        dependencies = pkg.dependencies ?? {}
        bundles = Array.isArray(pkg.dsh?.profile?.bundles)
          ? (pkg.dsh.profile.bundles as string[])
          : []
        linkPlugins = await classifyLinkPlugins(dependencies)
      } catch {
        // malformed package.json: keep file manifest only
      }
    }
    out.push({ name, root: profileRoot, files, bundles, dependencies, linkPlugins })
  }
  return out
}

/** Merge profile dependencies and cordis.patch.yml inserts into one plugin list with portability. */
async function inventoryPlugins(profiles: ProfileManifest[]): Promise<PluginManifest[]> {
  const byName = new Map<string, PluginManifest>()

  for (const p of profiles) {
    for (const lp of p.linkPlugins) {
      const kind = lp.kind as PluginKind
      const portability: PluginManifest['portability'] = kind === 'npm' || kind === 'git' ? 'reinstall' : 'manual'
      const sourcePath = kind === 'link' ? lp.resolved : undefined
      byName.set(lp.name, {
        name: lp.name,
        origin: 'dependency',
        source: lp.source,
        kind,
        portability,
        sourcePath,
        reason:
          kind === 'link' && !lp.resolvable ? `source dir missing: ${lp.resolved ?? lp.source}` : undefined,
      })
    }
  }

  for (const p of profiles) {
    for (const name of await readProfileInsertNames(p.root)) {
      if (!byName.has(name)) {
        byName.set(name, { name, origin: 'insert', source: name, kind: 'npm', portability: 'reinstall' })
      }
    }
  }

  return [...byName.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/** Extract the npm package names from a profile's cordis.patch.yml insert list. */
async function readProfileInsertNames(profileRoot: string): Promise<string[]> {
  let text: string
  try {
    text = await readFile(join(profileRoot, 'cordis.patch.yml'), 'utf8')
  } catch {
    return []
  }
  const names: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s+name:\s*['"]?([^'"#\s]+)['"]?\s*$/.exec(line)
    if (m) names.push(m[1])
  }
  return names
}

function listExcluded(dshHome: string, profiles: ProfileManifest[]): ExcludedPath[] {
  const out: ExcludedPath[] = [
    { path: join(dshHome, 'sessions'), reason: 'session history, not configuration' },
    { path: join(dshHome, 'storages'), reason: 'derived caches, rebuilt on demand' },
  ]
  for (const p of profiles) {
    out.push({ path: join(p.root, 'node_modules'), reason: 'reinstallable dependencies' })
  }
  return out
}

/** Recursively list files under `startDir`, with `relPath` relative to `relRoot`. */
async function walkFiles(startDir: string, relRoot: string = startDir): Promise<FileManifest[]> {
  const out: FileManifest[] = []
  const visit = async (dir: string): Promise<void> => {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (SKIP_DIRS.has(entry.name)) continue
      const full = join(dir, entry.name)
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        await visit(full)
      } else if (entry.isFile()) {
        out.push(await fileManifest(full, relRoot))
      }
    }
  }
  await visit(startDir)
  out.sort((a, b) => (a.relPath < b.relPath ? -1 : a.relPath > b.relPath ? 1 : 0))
  return out
}

async function fileManifest(absPath: string, relRoot: string): Promise<FileManifest> {
  const buf = await readFile(absPath)
  return {
    relPath: toPosix(relative(relRoot, absPath)),
    absPath,
    size: buf.length,
    sha256: createHash('sha256').update(buf).digest('hex'),
  }
}

function parsePresetYml(text: string): { name?: string; order?: number } {
  const out: { name?: string; order?: number } = {}
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed === '' || trimmed.startsWith('#') || /^\s/.test(line)) continue
    const match = /^([\w.-]+)\s*:\s*(.*)$/.exec(line)
    if (!match) continue
    const key = match[1]
    const val = match[2].trim()
    if (key === 'name') out.name = stripYamlScalar(val)
    else if (key === 'order') {
      const n = Number(val)
      if (Number.isFinite(n)) out.order = n
    }
  }
  return out
}

function stripYamlScalar(v: string): string {
  const t = v.trim()
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1)
  return t
}

async function classifyLinkPlugins(deps: Record<string, string>): Promise<LinkPluginManifest[]> {
  const out: LinkPluginManifest[] = []
  for (const [name, source] of Object.entries(deps)) {
    const kind = classifySpec(source)
    const manifest: LinkPluginManifest = { name, source, kind, resolvable: true }
    if (kind === 'link') {
      const target = source.slice('link:'.length)
      manifest.resolved = target
      const ok = await isDirectory(target)
      manifest.resolvable = ok
      if (!ok) manifest.warning = `link target missing: ${target}`
    } else if (kind === 'npm' || kind === 'git') {
      manifest.resolved = source
    }
    out.push(manifest)
  }
  return out
}

function classifySpec(spec: string): LinkPluginKind {
  if (spec.startsWith('link:')) return 'link'
  if (/^(https?|git\+https?|git\+ssh|git\+file|git:\/\/|ssh:\/\/)/.test(spec)) return 'git'
  if (spec.includes('.tar.gz') || spec.includes('.git')) return 'git'
  if (/^[\^~>=<*v]?\d/.test(spec) || spec === 'latest' || spec === '*') return 'npm'
  return 'unknown'
}

async function isDirectory(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isDirectory()
  } catch {
    return false
  }
}

async function isFile(p: string): Promise<boolean> {
  try {
    return (await stat(p)).isFile()
  } catch {
    return false
  }
}

function toPosix(p: string): string {
  return sep === '/' ? p : p.split(sep).join('/')
}
