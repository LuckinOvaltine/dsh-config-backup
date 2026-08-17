import { Context } from '@deepseek-ai/cordis'
import { defineTool, type JsonValue } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-host-webserver'
import { inventory, type InventoryResult } from './inventory.ts'
import { resolveDshHome } from './paths.ts'
import { makeConfigBackupRoutes } from './routes.ts'

/** Stable cordis plugin name (matches cordis.patch.yml insert id). */
export const name = 'config-backup'

/** The tool registry and web server must be present before we register. */
export const inject = ['tools', 'webServer']

export function apply(ctx: Context): void {
  ctx.tools.register(defineTool({
    name: 'export_config',
    description:
      'Inventory the current DSH configuration surface (user agent presets, skills, instructions, settings, credentials, and profiles) into a portable JSON manifest. Credential values are always redacted to a placeholder.',
    parameters: {
      dshHome: {
        type: 'string',
        description: 'Optional absolute path to the DSH home to inventory. Defaults to $DSH_HOME (or ~/.dsh).',
      },
    },
    output: {
      schema: { type: 'json' },
      render(_args, value) {
        return [{ type: 'text', text: summarizeInventory(value as unknown as InventoryResult) }]
      },
    },
    async execute(args) {
      const result = await inventory({ dshHome: args.dshHome ?? resolveDshHome() })
      return result as unknown as JsonValue
    },
  }))

  // Browser-facing JSON API backing the ex/import settings section.
  ctx.effect(
    () => {
      const disposers = makeConfigBackupRoutes().map((route) => ctx.webServer.register(route))
      return () => {
        for (const dispose of disposers) dispose()
      }
    },
    'config-backup: routes',
  )
}

function summarizeInventory(inv: InventoryResult): string {
  const fileCount =
    inv.agentPresets.reduce((n, p) => n + p.files.length, 0) +
    inv.skills.reduce((n, s) => n + s.files.length, 0) +
    inv.instructions.length +
    (inv.settings ? 1 : 0) +
    inv.profiles.reduce((n, p) => n + p.files.length, 0)
  const credentialKeys = inv.credentials.entries.map((e) => `${e.key}=${e.placeholder}`).join(', ') || '(none)'
  const linkWarnings = inv.profiles.reduce((n, p) => n + p.linkPlugins.filter((l) => l.warning).length, 0)
  const lines = [
    `DSH config inventory (format v${inv.formatVersion})`,
    `dshHome: ${inv.dshHome}`,
    `agent presets: ${inv.agentPresets.length}`,
    `skills: ${inv.skills.length}`,
    `config files: ${fileCount}`,
    `credentials (redacted): ${credentialKeys}`,
    `profiles: ${inv.profiles.map((p) => p.name).join(', ') || '(none)'}`,
    `link-plugin warnings: ${linkWarnings}`,
  ]
  if (inv.excluded.length > 0) {
    lines.push(`excluded: ${inv.excluded.map((e) => e.path).join(', ')}`)
  }
  return lines.join('\n')
}
