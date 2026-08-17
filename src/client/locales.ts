/**
 * dsh-config-backup locale dictionaries (zh/en).
 * @module dsh-config-backup/client/locales
 */

/** Dictionary namespace this package registers. */
export const NS = 'configBackup'

/** Chinese copy. */
export const zh = {
  nav: '配置备份',
  title: '配置备份',
  intro: '导出或导入 DSH 配置：Agent 预设、技能、指令、设置、凭据与档案。',
  'tab.export': '导出',
  'tab.import': '导入',
  'section.agentPresets': 'Agent 预设',
  'section.skills': '技能',
  'section.instructions': '指令',
  'section.settings': '设置',
  'section.credentials': '凭据',
  'section.profiles': '档案',
  'export.includePlaintext': '包含明文凭据值',
  'export.includePlaintextWarn': '开启后会把 .credentials.yaml 的值以明文写入导出包，请妥善保管。',
  'export.button': '导出',
  'export.busy': '导出中…',
  'export.done': '已导出 {count} 个文件，浏览器开始下载。',
  'export.customPlugins.title': '检测到自定义插件',
  'export.customPlugins.intro': '以下插件是本地开发、未发布（link 本地路径），跨机无法自动重装：',
  'export.customPlugins.hint': '请确认已备份这些插件的源代码文件夹，导入时才能引导你移植。',
  'export.customPlugins.keep': '记录并继续导出',
  'export.customPlugins.drop': '忽略自定义插件',
  'import.selectFile': '选择导出包（.json）',
  'import.pasteLabel': '或粘贴导出包内容',
  'import.pastePlaceholder': '粘贴导出的 JSON…',
  'import.preview': '检测到 {count} 个文件',
  'import.counts': '新增 {create} · 冲突 {conflict} · 无变化 {unchanged}',
  'import.action.create': '新增',
  'import.action.conflict': '冲突',
  'import.action.unchanged': '无变化',
  'import.conflictWarn': '目标已存在且内容不同，勾选将覆盖。',
  'import.credentials': '导入明文凭据',
  'import.credentialsWarn': '将覆盖 .credentials.yaml 中的凭据值。',
  'import.all': '一键全导入',
  'import.selected': '导入所选',
  'import.busy': '导入中…',
  'import.done': '导入完成。',
  'import.rolledBack': '导入失败，已回滚：{error}',
  'import.allUpToDate': '所有文件已是最新，无需导入。',
  'import.plugins.reinstall': '可自动重装（npm/git）',
  'import.plugins.manual': '需手动移植（本地 link）',
  'import.plugin.manualHint': '本地插件，源码原路径：',
  'import.result.reinstall': '已恢复声明，运行 pnpm install 重装',
  'import.result.manual': '需手动移植源码',
  'import.result.missingSource': '源码路径缺失，需手动重装',
  'status.written': '已写入',
  'status.unchanged': '无变化',
  'status.skipped': '已跳过',
  'status.error': '失败',
  'error.load': '读取导出包失败：{error}',
  'error.http': '请求失败：{error}',
  empty: '暂无可导入的文件。',
} as const

/** English copy. */
export const en = {
  nav: 'Config backup',
  title: 'Config backup',
  intro: 'Export or import DSH configuration: agent presets, skills, instructions, settings, credentials, and profiles.',
  'tab.export': 'Export',
  'tab.import': 'Import',
  'section.agentPresets': 'Agent presets',
  'section.skills': 'Skills',
  'section.instructions': 'Instructions',
  'section.settings': 'Settings',
  'section.credentials': 'Credentials',
  'section.profiles': 'Profiles',
  'export.includePlaintext': 'Include plaintext credential values',
  'export.includePlaintextWarn': 'When on, .credentials.yaml values are embedded in plaintext in the bundle. Keep it safe.',
  'export.button': 'Export',
  'export.busy': 'Exporting…',
  'export.done': 'Exported {count} files; the download started.',
  'export.customPlugins.title': 'Custom plugins detected',
  'export.customPlugins.intro': 'These plugins are local/development (link: local path) and cannot be reinstalled automatically on another machine:',
  'export.customPlugins.hint': 'Make sure you back up their source folders so import can guide the migration.',
  'export.customPlugins.keep': 'Record and continue',
  'export.customPlugins.drop': 'Ignore custom plugins',
  'import.selectFile': 'Choose a bundle (.json)',
  'import.pasteLabel': 'or paste the bundle',
  'import.pastePlaceholder': 'Paste the exported JSON…',
  'import.preview': 'Detected {count} files',
  'import.counts': '{create} create · {conflict} conflict · {unchanged} unchanged',
  'import.action.create': 'Create',
  'import.action.conflict': 'Conflict',
  'import.action.unchanged': 'Unchanged',
  'import.conflictWarn': 'The target exists and differs; checking overwrites it.',
  'import.credentials': 'Import plaintext credentials',
  'import.credentialsWarn': 'Overwrites credential values in .credentials.yaml.',
  'import.all': 'Import all',
  'import.selected': 'Import selected',
  'import.busy': 'Importing…',
  'import.done': 'Import complete.',
  'import.rolledBack': 'Import failed and rolled back: {error}',
  'import.allUpToDate': 'All files are already up to date; nothing to import.',
  'import.plugins.reinstall': 'Reinstallable (npm/git)',
  'import.plugins.manual': 'Needs manual migration (local link)',
  'import.plugin.manualHint': 'Local plugin, original source path: ',
  'import.result.reinstall': 'Declaration restored; run pnpm install',
  'import.result.manual': 'Needs manual source migration',
  'import.result.missingSource': 'Source path missing; reinstall manually',
  'status.written': 'written',
  'status.unchanged': 'unchanged',
  'status.skipped': 'skipped',
  'status.error': 'failed',
  'error.load': 'Failed to read bundle: {error}',
  'error.http': 'Request failed: {error}',
  empty: 'Nothing to import.',
} as const

/** Key union for this namespace. */
export type ExImportKey = keyof typeof zh

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** dsh-config-backup settings section copy. */
    configBackup: ExImportKey
  }
}
