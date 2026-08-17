import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { BundleFile, ExportBundle, PluginManifest, PluginPortability } from './bundle.ts'
import { assertSafeRelPath } from './bundle.ts'
import { isFile, sha256File } from './fsutil.ts'

export type ImportAction = 'create' | 'unchanged' | 'conflict'

export interface ImportPreviewFile {
  path: string
  action: ImportAction
  exists: boolean
  existingSha256?: string
  size: number
}

export interface ImportPreview {
  targetHome: string
  files: ImportPreviewFile[]
  credentials: { mode: 'redacted' | 'plaintext'; keys: string[]; targetExists: boolean }
  counts: { create: number; unchanged: number; conflict: number }
  plugins: { reinstall: PluginManifest[]; manual: PluginManifest[] }
}

/** Dry-run: compare the bundle against the target home without writing. */
export async function previewImport(bundle: ExportBundle, targetHome: string): Promise<ImportPreview> {
  const files: ImportPreviewFile[] = []
  for (const f of bundle.files) {
    const target = join(targetHome, assertSafeRelPath(f.path))
    const exists = await isFile(target)
    if (!exists) {
      files.push({ path: f.path, action: 'create', exists: false, size: f.size })
    } else {
      const existingSha256 = await sha256File(target)
      if (existingSha256 === f.sha256) {
        files.push({ path: f.path, action: 'unchanged', exists: true, existingSha256, size: f.size })
      } else {
        files.push({ path: f.path, action: 'conflict', exists: true, existingSha256, size: f.size })
      }
    }
  }
  const counts = {
    create: files.filter((f) => f.action === 'create').length,
    unchanged: files.filter((f) => f.action === 'unchanged').length,
    conflict: files.filter((f) => f.action === 'conflict').length,
  }
  return {
    targetHome,
    files,
    credentials: {
      mode: bundle.credentials.mode,
      keys: bundle.credentials.keys,
      targetExists: await isFile(join(targetHome, '.credentials.yaml')),
    },
    counts,
    plugins: {
      reinstall: bundle.plugins.filter((p) => p.portability === 'reinstall'),
      manual: bundle.plugins.filter((p) => p.portability === 'manual'),
    },
  }
}

export type ImportFileStatus = 'written' | 'unchanged' | 'skipped' | 'error'

export interface ImportResultFile {
  path: string
  status: ImportFileStatus
  error?: string
}

export type ImportPluginStatus = 'reinstall' | 'manual' | 'missing-source'

export interface ImportPluginResult {
  name: string
  portability: PluginPortability
  status: ImportPluginStatus
  sourcePath?: string
  reason?: string
}

export interface ImportResult {
  ok: boolean
  targetHome: string
  files: ImportResultFile[]
  plugins: ImportPluginResult[]
  rolledBack: boolean
  error?: string
}

export interface ApplyOptions {
  bundle: ExportBundle
  targetHome: string
  /** Overwrite decisions for conflicting paths: path → overwrite (default false = skip). */
  overwrite?: Record<string, boolean>
  /** Optional whitelist of bundle-relative paths to import; absent = import all. */
  paths?: string[]
}

/** Apply the bundle, backing up overwritten files and rolling back on any failure. */
export async function applyImport(options: ApplyOptions): Promise<ImportResult> {
  const { bundle, targetHome, overwrite = {}, paths } = options

  interface Step {
    file: BundleFile
    write: boolean
    existed: boolean
    backup?: Buffer
    skipStatus?: 'unchanged' | 'skipped'
  }
  const steps: Step[] = []
  for (const f of bundle.files) {
    if (paths !== undefined && !paths.includes(f.path)) {
      steps.push({ file: f, write: false, existed: false, skipStatus: 'skipped' })
      continue
    }
    const target = join(targetHome, assertSafeRelPath(f.path))
    const exists = await isFile(target)
    if (!exists) {
      steps.push({ file: f, write: true, existed: false })
    } else {
      const existingSha256 = await sha256File(target)
      if (existingSha256 === f.sha256) {
        steps.push({ file: f, write: false, existed: true, skipStatus: 'unchanged' })
      } else if (overwrite[f.path] === true) {
        steps.push({ file: f, write: true, existed: true, backup: await readFile(target) })
      } else {
        steps.push({ file: f, write: false, existed: true, skipStatus: 'skipped' })
      }
    }
  }

  const results: ImportResultFile[] = []
  const written: { path: string; existed: boolean; backup?: Buffer }[] = []
  let failure: string | undefined

  for (const step of steps) {
    if (!step.write) {
      results.push({ path: step.file.path, status: step.skipStatus ?? 'unchanged' })
      continue
    }
    const target = join(targetHome, step.file.path)
    try {
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, Buffer.from(step.file.content, 'base64'))
      written.push({ path: step.file.path, existed: step.existed, backup: step.backup })
      results.push({ path: step.file.path, status: 'written' })
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error)
      results.push({ path: step.file.path, status: 'error', error: failure })
      break
    }
  }

  if (failure !== undefined) {
    for (const w of [...written].reverse()) {
      const target = join(targetHome, w.path)
      try {
        if (w.existed && w.backup) await writeFile(target, w.backup)
        else await rm(target, { force: true })
      } catch {
        // best-effort rollback; already reported the primary failure
      }
    }
    return { ok: false, targetHome, files: results, plugins: buildPluginResults(bundle), rolledBack: true, error: failure }
  }

  return { ok: true, targetHome, files: results, plugins: buildPluginResults(bundle), rolledBack: false }
}

/** Classify how each bundled plugin will be restored on this machine (no shell is run here). */
function buildPluginResults(bundle: ExportBundle): ImportPluginResult[] {
  return bundle.plugins.map((p) => {
    if (p.portability === 'reinstall') {
      return {
        name: p.name,
        portability: p.portability,
        status: 'reinstall',
        reason: 'declaration restored; run pnpm install to fetch it',
      }
    }
    const hasSource = typeof p.sourcePath === 'string' && p.sourcePath.length > 0
    return {
      name: p.name,
      portability: p.portability,
      status: hasSource ? 'manual' : 'missing-source',
      sourcePath: p.sourcePath,
      reason: hasSource
        ? 'local plugin; copy its source dir back, update the link path, then pnpm install'
        : 'local plugin source dir unknown; reinstall it manually',
    }
  })
}
