/**
 * The config-backup settings section: export the portable config surface as a
 * JSON bundle, and import a bundle back (preview → select/overwrite → apply).
 * Talks to the host's same-origin `/api/config-backup/*` JSON endpoints.
 * @module dsh-config-backup/client/ExImportSection
 */

import { useRef, useState, type CSSProperties, type ChangeEvent, type ReactNode } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { NS, type ExImportKey } from './locales.ts'

export type ExImportSectionProps = PropsRuntime<'settings.section'> & PropsLocale<typeof NS>

type SectionKey = 'agentPresets' | 'skills' | 'instructions' | 'settings' | 'credentials' | 'profiles'
type SectionSelection = Record<SectionKey, boolean>

interface BundleFile {
  path: string
  sha256: string
  size: number
  content: string
}

interface Bundle {
  format: string
  version: number
  exportedAt: string
  sourceHome: string
  selection: SectionSelection
  credentials: { mode: 'redacted' | 'plaintext'; keys: string[]; values?: Record<string, string> }
  files: BundleFile[]
  plugins: PluginItem[]
  summary: { fileCount: number }
}

interface PluginItem {
  name: string
  source: string
  kind: 'link' | 'npm' | 'git' | 'unknown'
  origin: 'dependency' | 'insert'
  portability: 'reinstall' | 'manual'
  sourcePath?: string
  reason?: string
}

interface PreviewFile {
  path: string
  action: 'create' | 'unchanged' | 'conflict'
  size: number
}

interface Preview {
  files: PreviewFile[]
  credentials: { mode: 'redacted' | 'plaintext'; keys: string[]; targetExists: boolean }
  counts: { create: number; unchanged: number; conflict: number }
  plugins: { reinstall: PluginItem[]; manual: PluginItem[] }
}

interface ApplyPluginResult {
  name: string
  portability: 'reinstall' | 'manual'
  status: 'reinstall' | 'manual' | 'missing-source'
  sourcePath?: string
  reason?: string
}

interface ApplyResult {
  ok: boolean
  rolledBack: boolean
  files: { path: string; status: 'written' | 'unchanged' | 'skipped' | 'error'; error?: string }[]
  plugins: ApplyPluginResult[]
  error?: string
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init)
  let body: unknown
  try {
    body = await res.json()
  } catch {
    body = undefined
  }
  if (!res.ok) {
    throw new Error((body as { error?: string } | undefined)?.error ?? `HTTP ${res.status}`)
  }
  return body as T
}

function downloadBundle(bundle: Bundle): void {
  const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `dsh-config-backup-${bundle.exportedAt.replace(/[:.]/g, '-')}.json`
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

const SECTION_KEYS: SectionKey[] = ['agentPresets', 'skills', 'instructions', 'settings', 'credentials', 'profiles']

const s = {
  section: { display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 720 } as CSSProperties,
  title: { margin: 0, fontSize: 16, fontWeight: 500, lineHeight: '24px', color: 'var(--dsw-alias-label-primary)' } as CSSProperties,
  intro: { margin: 0, fontSize: 14, lineHeight: '22px', color: 'var(--dsw-alias-label-tertiary)' } as CSSProperties,
  tabs: { display: 'flex', gap: 8 } as CSSProperties,
  tab: { padding: '8px 12px', cursor: 'pointer', background: 'none', border: 'none', borderBottom: '2px solid transparent', font: 'inherit', fontSize: 14, color: 'var(--dsw-alias-label-secondary)' } as CSSProperties,
  tabActive: { color: 'var(--dsw-alias-label-primary)', borderBottom: '2px solid var(--dsw-alias-brand-primary)' } as CSSProperties,
  panel: { display: 'flex', flexDirection: 'column', gap: 12 } as CSSProperties,
  field: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, color: 'var(--dsw-alias-label-primary)' } as CSSProperties,
  hint: { margin: 0, fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-label-tertiary)' } as CSSProperties,
  warn: { margin: 0, fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-state-warn-label)' } as CSSProperties,
  error: { margin: 0, fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-state-error-primary)' } as CSSProperties,
  ok: { margin: 0, fontSize: 12, lineHeight: '18px', color: 'var(--dsw-alias-state-success-primary)' } as CSSProperties,
  button: {
    alignSelf: 'flex-start', height: 32, padding: '0 14px', border: 'none', borderRadius: 16,
    cursor: 'pointer', font: 'inherit', fontSize: 14, lineHeight: '22px', display: 'inline-flex', alignItems: 'center',
    background: 'var(--dsw-alias-button-primary-fill)', color: 'var(--dsw-alias-label-primary-foreground)',
  } as CSSProperties,
  buttonGhost: {
    alignSelf: 'flex-start', height: 32, padding: '0 14px', borderRadius: 16, cursor: 'pointer', font: 'inherit',
    fontSize: 14, lineHeight: '22px', display: 'inline-flex', alignItems: 'center',
    border: '1px solid var(--dsw-alias-border-l2)', color: 'var(--dsw-alias-label-primary)', background: 'none',
  } as CSSProperties,
  row: { border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6 } as CSSProperties,
  rowHead: { display: 'flex', alignItems: 'center', gap: 8 } as CSSProperties,
  path: { fontFamily: 'var(--ds-font-family-code)', fontSize: 13, overflowWrap: 'anywhere', flex: 1, color: 'var(--dsw-alias-label-primary)' } as CSSProperties,
  badge: { fontSize: 11, lineHeight: '16px', padding: '1px 8px', borderRadius: 4, border: '1px solid var(--dsw-alias-border-l3)', color: 'var(--dsw-alias-label-secondary)' } as CSSProperties,
  badgeConflict: { color: 'var(--dsw-alias-state-warn-label)', border: '1px solid var(--dsw-alias-state-warn-label)' } as CSSProperties,
  textarea: {
    boxSizing: 'border-box', width: '100%', minHeight: 96, border: '1px solid var(--dsw-alias-border-l2)',
    background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)', borderRadius: 8,
    padding: 8, font: 'inherit', fontSize: 13,
  } as CSSProperties,
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap' } as CSSProperties,
  notice: {
    border: '1px solid var(--dsw-alias-border-l2)',
    borderRadius: 10,
    padding: '12px',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  } as CSSProperties,
  list: { margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 4 } as CSSProperties,
}

/** A self-drawn, always-visible checkbox row (native inputs render invisible in the settings panel). */
function Check(props: { checked: boolean; disabled?: boolean; onToggle: () => void; children: ReactNode; style?: CSSProperties }) {
  const { checked, disabled = false, onToggle, children, style } = props
  return (
    <div
      role="checkbox"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? undefined : 0}
      onClick={disabled ? undefined : onToggle}
      onKeyDown={
        disabled
          ? undefined
          : (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onToggle()
              }
            }
      }
      style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: disabled ? 'default' : 'pointer', ...style }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 16,
          height: 16,
          flexShrink: 0,
          borderRadius: 4,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxSizing: 'border-box',
          border: '1px solid var(--dsw-alias-border-l2)',
          background: checked
            ? disabled
              ? 'var(--dsw-alias-border-l2)'
              : 'var(--dsw-alias-brand-primary)'
            : 'transparent',
          color: checked
            ? disabled
              ? 'var(--dsw-alias-label-tertiary)'
              : 'var(--dsw-alias-label-primary-foreground)'
            : 'transparent',
          fontSize: 12,
          fontWeight: 700,
          lineHeight: 1,
        }}
      >
        {checked ? '✓' : null}
      </span>
      {children}
    </div>
  )
}

export function ExImportSection(props: ExImportSectionProps) {
  const { t } = props
  const [mode, setMode] = useState<'export' | 'import'>('export')

  const [selection, setSelection] = useState<SectionSelection>({
    agentPresets: true,
    skills: true,
    instructions: true,
    settings: true,
    credentials: true,
    profiles: true,
  })
  const [includePlaintext, setIncludePlaintext] = useState(false)
  const [exportBusy, setExportBusy] = useState(false)
  const [exportMsg, setExportMsg] = useState<{ ok: boolean; text: string }>()

  const [bundle, setBundle] = useState<Bundle>()
  const [preview, setPreview] = useState<Preview>()
  const [chosen, setChosen] = useState<Record<string, boolean>>({})
  const [importCredentials, setImportCredentials] = useState(false)
  const [importBusy, setImportBusy] = useState(false)
  const [applyMsg, setApplyMsg] = useState<{ ok: boolean; text: string; plugins?: ApplyPluginResult[] }>()
  const [loadError, setLoadError] = useState<string>()
  const [pendingExport, setPendingExport] = useState<Bundle>()

  const fileRef = useRef<HTMLInputElement>(null)
  const pasteRef = useRef<HTMLTextAreaElement>(null)

  const selectedCount = preview
    ? preview.files.filter((f) => f.action !== 'unchanged' && chosen[f.path] === true).length
    : 0
  const actionableCount = preview ? preview.counts.create + preview.counts.conflict : 0

  const toggleSection = (key: SectionKey): void => {
    setSelection((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const doExport = async (): Promise<void> => {
    setExportBusy(true)
    setExportMsg(undefined)
    setPendingExport(undefined)
    try {
      const out = await api<Bundle>('/api/config-backup/export', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ selection, includePlaintextCredentials: includePlaintext }),
      })
      const manual = out.plugins?.filter((p) => p.portability === 'manual') ?? []
      if (manual.length > 0) {
        setPendingExport(out)
        return
      }
      downloadBundle(out)
      setExportMsg({ ok: true, text: t('export.done', { count: out.files.length }) })
    } catch (e) {
      setExportMsg({ ok: false, text: t('error.http', { error: message(e) }) })
    } finally {
      setExportBusy(false)
    }
  }

  const confirmExport = (keep: boolean): void => {
    if (!pendingExport) return
    const out = keep
      ? pendingExport
      : { ...pendingExport, plugins: (pendingExport.plugins ?? []).filter((p) => p.portability !== 'manual') }
    setPendingExport(undefined)
    downloadBundle(out)
    setExportMsg({ ok: true, text: t('export.done', { count: out.files.length }) })
  }

  const pluginStatusLabel = (status: 'reinstall' | 'manual' | 'missing-source'): string => {
    if (status === 'reinstall') return t('import.result.reinstall')
    if (status === 'manual') return t('import.result.manual')
    return t('import.result.missingSource')
  }

  const loadBundle = async (raw: string): Promise<void> => {
    setLoadError(undefined)
    let parsed: Bundle
    try {
      parsed = JSON.parse(raw) as Bundle
    } catch {
      setLoadError(t('error.load', { error: 'invalid JSON' }))
      return
    }
    try {
      const p = await api<Preview>('/api/config-backup/import/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bundle: parsed }),
      })
      setBundle(parsed)
      setPreview(p)
      setApplyMsg(undefined)
      setImportCredentials(false)
      const next: Record<string, boolean> = {}
      for (const f of p.files) {
        if (f.action === 'create') next[f.path] = true
      }
      setChosen(next)
    } catch (e) {
      setLoadError(t('error.http', { error: message(e) }))
    }
  }

  const onFile = (e: ChangeEvent<HTMLInputElement>): void => {
    const f = e.target.files?.[0]
    if (!f) return
    const reader = new FileReader()
    reader.onload = () => loadBundle(String(reader.result))
    reader.readAsText(f)
  }

  const onPaste = (): void => {
    if (pasteRef.current) loadBundle(pasteRef.current.value)
  }

  const toggleFile = (path: string): void => {
    setChosen((prev) => ({ ...prev, [path]: !prev[path] }))
  }

  const importAll = (): void => {
    if (!preview) return
    const next: Record<string, boolean> = {}
    for (const f of preview.files) {
      if (f.action !== 'unchanged') next[f.path] = true
    }
    setChosen(next)
  }

  const doApply = async (): Promise<void> => {
    if (!bundle || !preview) return
    setImportBusy(true)
    setApplyMsg(undefined)
    try {
      const paths: string[] = []
      const overwrite: Record<string, boolean> = {}
      for (const f of preview.files) {
        if (f.action === 'unchanged' || !chosen[f.path]) continue
        paths.push(f.path)
        if (f.action === 'conflict') overwrite[f.path] = true
      }
      const r = await api<ApplyResult>('/api/config-backup/import/apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bundle, overwrite, paths, importCredentials }),
      })
      setApplyMsg(
        r.ok
          ? { ok: true, text: t('import.done'), plugins: r.plugins }
          : { ok: false, text: t('import.rolledBack', { error: r.error ?? '' }), plugins: r.plugins },
      )
    } catch (e) {
      setApplyMsg({ ok: false, text: t('error.http', { error: message(e) }) })
    } finally {
      setImportBusy(false)
    }
  }

  const renderExport = () => (
    <div style={s.panel}>
      {SECTION_KEYS.map((key) => (
        <Check key={key} checked={selection[key]} onToggle={() => toggleSection(key)} style={s.field}>
          <span>{t(`section.${key}` as ExImportKey)}</span>
        </Check>
      ))}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <Check checked={includePlaintext} onToggle={() => setIncludePlaintext(!includePlaintext)} style={s.field}>
          <span>{t('export.includePlaintext')}</span>
        </Check>
        {includePlaintext && <p style={s.warn}>{t('export.includePlaintextWarn')}</p>}
      </div>
      <div style={s.actions}>
        <button style={s.button} disabled={exportBusy} onClick={doExport}>
          {exportBusy ? t('export.busy') : t('export.button')}
        </button>
      </div>
      {pendingExport && (
        <div style={s.notice}>
          <p style={s.title}>{t('export.customPlugins.title')}</p>
          <p style={s.hint}>{t('export.customPlugins.intro')}</p>
          <ul style={s.list}>
            {(pendingExport.plugins ?? [])
              .filter((p) => p.portability === 'manual')
              .map((p) => (
                <li key={p.name} style={s.path}>
                  {p.name}
                  {p.sourcePath ? ` — ${p.sourcePath}` : ''}
                </li>
              ))}
          </ul>
          <p style={s.warn}>{t('export.customPlugins.hint')}</p>
          <div style={s.actions}>
            <button style={s.button} onClick={() => confirmExport(true)}>
              {t('export.customPlugins.keep')}
            </button>
            <button style={s.buttonGhost} onClick={() => confirmExport(false)}>
              {t('export.customPlugins.drop')}
            </button>
          </div>
        </div>
      )}
      {exportMsg && <p style={exportMsg.ok ? s.ok : s.error}>{exportMsg.text}</p>}
    </div>
  )

  const renderImport = () => (
    <div style={s.panel}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <input ref={fileRef} type="file" accept=".json,application/json" onChange={onFile} style={{ display: 'none' }} />
        <button style={s.buttonGhost} onClick={() => fileRef.current?.click()}>
          {t('import.selectFile')}
        </button>
        <span style={s.hint}>{t('import.pasteLabel')}</span>
        <textarea ref={pasteRef} style={s.textarea} placeholder={t('import.pastePlaceholder')} />
        <button style={s.buttonGhost} onClick={onPaste}>
          {t('import.selected')}
        </button>
      </div>
      {loadError && <p style={s.error}>{loadError}</p>}
      {preview && (
        <>
          <p style={s.hint}>
            {t('import.preview', { count: preview.files.length })} — {t('import.counts', preview.counts)}
          </p>
          {actionableCount === 0 && <p style={s.ok}>{t('import.allUpToDate')}</p>}
          {preview.files.length === 0 && <p style={s.hint}>{t('empty')}</p>}
          {preview.plugins && (preview.plugins.reinstall.length > 0 || preview.plugins.manual.length > 0) && (
            <div style={s.notice}>
              {preview.plugins.reinstall.length > 0 && (
                <p style={s.hint}>
                  {t('import.plugins.reinstall')}：{preview.plugins.reinstall.map((p) => p.name).join(', ')}
                </p>
              )}
              {preview.plugins.manual.length > 0 && (
                <>
                  <p style={s.warn}>{t('import.plugins.manual')}：</p>
                  <ul style={s.list}>
                    {preview.plugins.manual.map((p) => (
                      <li key={p.name} style={s.path}>
                        {p.name} — {t('import.plugin.manualHint')}
                        {p.sourcePath ?? '?'}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
          {preview.files.map((f) => {
            const unchanged = f.action === 'unchanged'
            return (
              <div key={f.path} style={s.row}>
                <div style={s.rowHead}>
                  <Check
                    checked={unchanged ? true : chosen[f.path] === true}
                    disabled={unchanged}
                    onToggle={() => toggleFile(f.path)}
                    style={{ flex: 1, minWidth: 0 }}
                  >
                    <span style={s.path}>{f.path}</span>
                  </Check>
                  <span style={{ ...s.badge, ...(f.action === 'conflict' ? s.badgeConflict : undefined) }}>
                    {t(`import.action.${f.action}` as ExImportKey)}
                  </span>
                </div>
                {f.action === 'conflict' && <p style={s.warn}>{t('import.conflictWarn')}</p>}
              </div>
            )
          })}
          {bundle?.credentials.mode === 'plaintext' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <Check checked={importCredentials} onToggle={() => setImportCredentials(!importCredentials)} style={s.field}>
                <span>{t('import.credentials')}</span>
              </Check>
              {importCredentials && <p style={s.warn}>{t('import.credentialsWarn')}</p>}
            </div>
          )}
          <div style={s.actions}>
            <button style={s.button} disabled={importBusy || selectedCount === 0} onClick={doApply}>
              {importBusy ? t('import.busy') : t('import.selected')}
            </button>
            <button style={s.buttonGhost} disabled={importBusy} onClick={importAll}>
              {t('import.all')}
            </button>
          </div>
          {applyMsg && <p style={applyMsg.ok ? s.ok : s.error}>{applyMsg.text}</p>}
          {applyMsg?.plugins && applyMsg.plugins.length > 0 && (
            <div style={s.notice}>
              {applyMsg.plugins.map((p) => (
                <p key={p.name} style={p.status === 'reinstall' ? s.hint : s.warn}>
                  {p.name}：{pluginStatusLabel(p.status)}
                  {p.status === 'manual' && p.sourcePath ? `（${t('import.plugin.manualHint')}${p.sourcePath}）` : ''}
                </p>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )

  return (
    <div style={s.section}>
      <h2 style={s.title}>{t('title')}</h2>
      <p style={s.intro}>{t('intro')}</p>
      <div style={s.tabs}>
        <button style={{ ...s.tab, ...(mode === 'export' ? s.tabActive : undefined) }} onClick={() => setMode('export')}>
          {t('tab.export')}
        </button>
        <button style={{ ...s.tab, ...(mode === 'import' ? s.tabActive : undefined) }} onClick={() => setMode('import')}>
          {t('tab.import')}
        </button>
      </div>
      {mode === 'export' ? renderExport() : renderImport()}
    </div>
  )
}
