/**
 * dsh-config-backup browser half — registers the config ex/import page into the
 * official settings panel (`settings.section`) and drives the host's same-origin
 * `/api/config-backup/*` JSON endpoints.
 * @module dsh-config-backup/client
 */

import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: pulls the settings SlotMap merge (the `settings.section` key).
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { ExImportSection, type ExImportSectionProps } from './ExImportSection.tsx'
import { en, zh, type ExImportKey } from './locales.ts'

export { ExImportSection } from './ExImportSection.tsx'
export type { ExImportSectionProps } from './ExImportSection.tsx'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** dsh-config-backup settings section copy. */
    configBackup: ExImportKey
  }
}

/** Dictionary namespace owned by this plugin. */
const NS = 'configBackup'

/** Required services: slots for the settings.section entry, locale for the copy. */
export const inject = ['slots', 'locale']

/**
 * Register the ex/import page into the settings panel.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-config-backup: dictionaries')

  const t = ctx.locale.bind(NS)

  ctx.slots.inject('settings.section', () =>
    ctx.slots.register(
      {
        name: 'settings.section',
        id: 'config-backup',
        order: 90,
        label: () => t('nav'),
        locale: NS,
      },
      ExImportSection,
    ),
  )
}
