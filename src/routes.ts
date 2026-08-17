import type { IncomingMessage, ServerResponse } from 'node:http'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { WebRoute } from '@deepseek-ai/dsh-host-webserver'
import { inventory } from './inventory.ts'
import { parseBundle, serializeBundle, type SectionSelection } from './bundle.ts'
import { applyImport, previewImport } from './import.ts'
import { resolveDshHome } from './paths.ts'

/** Browser-facing base path of the config backup API. */
export const API_PREFIX = '/api/config-backup'

const MAX_BODY_BYTES = 50 * 1024 * 1024

class BadRequest extends Error {}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function json(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent) return
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

function requireMethod(req: IncomingMessage, res: ServerResponse, method: string): boolean {
  if (req.method === method) return true
  json(res, 405, { ok: false, error: 'method-not-allowed' })
  return false
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > MAX_BODY_BYTES) throw new BadRequest('request body too large')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new BadRequest('invalid JSON body')
  }
}

function getRoute(path: string, run: () => unknown): WebRoute {
  return {
    kind: 'exact',
    path,
    handler: (req, res): void => {
      if (!requireMethod(req, res, 'GET')) return
      Promise.resolve(run()).then((v) => json(res, 200, v), (e) => json(res, 500, { ok: false, error: message(e) }))
    },
  }
}

function postRoute(path: string, run: (body: unknown) => unknown): WebRoute {
  return {
    kind: 'exact',
    path,
    handler: (req, res): void => {
      if (!requireMethod(req, res, 'POST')) return
      readJson(req)
        .then((body) => run(body))
        .then((value) => json(res, 200, value))
        .catch((error) => json(res, error instanceof BadRequest ? 400 : 500, { ok: false, error: message(error) }))
    },
  }
}

const ALL_SECTIONS: SectionSelection = {
  agentPresets: true,
  skills: true,
  instructions: true,
  settings: true,
  credentials: true,
  profiles: true,
}

function normalizeSelection(raw: unknown): SectionSelection {
  if (typeof raw !== 'object' || raw === null) return { ...ALL_SECTIONS }
  const src = raw as Record<string, unknown>
  const out = { ...ALL_SECTIONS }
  for (const key of Object.keys(out) as (keyof SectionSelection)[]) {
    if (typeof src[key] === 'boolean') out[key] = src[key] as boolean
  }
  return out
}

/** Quote a scalar only when it would otherwise break flat YAML. */
function yamlScalar(v: string): string {
  if (/^[\w./+-]+$/.test(v)) return v
  return `'${v.replaceAll("'", "''")}'`
}

async function writeCredentials(values: Record<string, string>): Promise<{ written: boolean; error?: string }> {
  const path = join(resolveDshHome(), '.credentials.yaml')
  const text = Object.entries(values).map(([k, v]) => `${k}: ${yamlScalar(v)}`).join('\n') + '\n'
  let backup: Buffer | undefined
  try {
    backup = await readFile(path)
  } catch {
    // no existing credentials file
  }
  try {
    await writeFile(path, text)
    return { written: true }
  } catch (error) {
    if (backup) {
      try {
        await writeFile(path, backup)
      } catch {
        // best-effort restore
      }
    }
    return { written: false, error: message(error) }
  }
}

/** Build the host HTTP route family backing the ex/import settings section. */
export function makeConfigBackupRoutes(): WebRoute[] {
  return [
    getRoute(`${API_PREFIX}/inventory`, () => inventory()),
    postRoute(`${API_PREFIX}/export`, (body) => {
      const req = (body ?? {}) as { selection?: unknown; includePlaintextCredentials?: unknown }
      return inventory().then((inv) =>
        serializeBundle({
          inventory: inv,
          selection: normalizeSelection(req.selection),
          includePlaintextCredentials: req.includePlaintextCredentials === true,
        }),
      )
    }),
    postRoute(`${API_PREFIX}/import/preview`, (body) => {
      const bundle = parseBundle((body as { bundle?: unknown } | undefined)?.bundle)
      return previewImport(bundle, resolveDshHome())
    }),
    postRoute(`${API_PREFIX}/import/apply`, async (body) => {
      const req = (body ?? {}) as { bundle?: unknown; overwrite?: unknown; paths?: unknown; importCredentials?: unknown }
      const bundle = parseBundle(req.bundle)
      const result = await applyImport({
        bundle,
        targetHome: resolveDshHome(),
        overwrite: (req.overwrite ?? {}) as Record<string, boolean>,
        paths: Array.isArray(req.paths) ? (req.paths as string[]) : undefined,
      })
      if (result.ok && req.importCredentials === true && bundle.credentials.mode === 'plaintext' && bundle.credentials.values) {
        return { ...result, credentials: await writeCredentials(bundle.credentials.values) }
      }
      return { ...result, credentials: { written: false, reason: 'skipped' } }
    }),
  ]
}
