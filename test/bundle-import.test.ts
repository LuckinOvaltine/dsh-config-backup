import { test } from 'node:test'
import assert from 'node:assert/strict'
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inventory } from '../src/inventory.ts'
import { assertSafeRelPath, parseBundle, serializeBundle, type SectionSelection } from '../src/bundle.ts'
import { applyImport, previewImport } from '../src/import.ts'

const ALL: SectionSelection = {
  agentPresets: true,
  skills: true,
  instructions: true,
  settings: true,
  credentials: true,
  profiles: true,
}

async function srcFixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-cb-src-'))
  await mkdir(join(root, '.agent-presets', 'p1'), { recursive: true })
  await mkdir(join(root, 'skills', 's1'), { recursive: true })
  await writeFile(join(root, '.agent-presets', 'p1', 'preset.yml'), 'name: P1\n')
  await writeFile(join(root, '.agent-presets', 'p1', 'agent.cordis.yml'), 'plugins: []\n')
  await writeFile(join(root, 'skills', 's1', 'SKILL.md'), '# S1\n')
  await writeFile(join(root, 'settings.yaml'), 'a: 1\n')
  await writeFile(join(root, '.credentials.yaml'), 'DEEPSEEK_API_KEY: sk-secret-9\n')
  return root
}

async function exists(p: string): Promise<boolean> {
  try {
    await access(p)
    return true
  } catch {
    return false
  }
}

test('serializeBundle redacts credentials by default and embeds plaintext on opt-in', async () => {
  const src = await srcFixture()
  try {
    const inv = await inventory({ dshHome: src, now: new Date('2024-01-01T00:00:00Z') })

    const redacted = await serializeBundle({ inventory: inv, selection: ALL })
    assert.equal(redacted.credentials.mode, 'redacted')
    assert.deepEqual(redacted.credentials.keys, ['DEEPSEEK_API_KEY'])
    assert.equal(redacted.credentials.values, undefined)
    assert.ok(!JSON.stringify(redacted).includes('sk-secret-9'), 'plaintext must not leak')

    const plain = await serializeBundle({ inventory: inv, selection: ALL, includePlaintextCredentials: true })
    assert.equal(plain.credentials.mode, 'plaintext')
    assert.deepEqual(plain.credentials.values, { DEEPSEEK_API_KEY: 'sk-secret-9' })

    // 2 preset + 1 skill + 1 settings = 4 files (credentials travels via the credentials field)
    assert.equal(redacted.files.length, 4)
    const paths = redacted.files.map((f) => f.path).sort()
    assert.deepEqual(paths, [
      '.agent-presets/p1/agent.cordis.yml',
      '.agent-presets/p1/preset.yml',
      'settings.yaml',
      'skills/s1/SKILL.md',
    ])
  } finally {
    await rm(src, { recursive: true, force: true })
  }
})

test('parseBundle rejects unsafe paths and unsupported shape', () => {
  assert.throws(() => assertSafeRelPath('../x'), /unsafe/)
  assert.throws(() => assertSafeRelPath('/abs'), /unsafe/)
  assert.throws(() => assertSafeRelPath('C:/x'), /unsafe/)
  assert.throws(() => assertSafeRelPath('a/./b'), /unsafe/)
  assert.equal(assertSafeRelPath('a/b/c.yaml'), 'a/b/c.yaml')

  assert.throws(() => parseBundle({ format: 'x' }), /unsupported format/)
  assert.throws(() => parseBundle({ format: 'dsh-config-backup', version: 99, files: [] }), /unsupported version/)
  const bad = {
    format: 'dsh-config-backup',
    version: 1,
    files: [{ path: '../evil', sha256: 'a'.repeat(64), content: 'x', size: 1 }],
  }
  assert.throws(() => parseBundle(bad), /unsafe/)
})

test('parseBundle parses the plugins section and infers portability', () => {
  const b = parseBundle({
    format: 'dsh-config-backup',
    version: 1,
    files: [],
    plugins: [
      { name: 'a', origin: 'dependency', source: 'link:D:/x', kind: 'link', portability: 'manual', sourcePath: 'D:/x' },
      { name: 'b', origin: 'dependency', source: '^1.0.0', kind: 'npm' },
      { name: 'c', origin: 'insert', source: 'c', kind: 'npm', portability: 'reinstall' },
    ],
  })
  assert.equal(b.plugins.length, 3)
  assert.equal(b.plugins[0].portability, 'manual')
  assert.equal(b.plugins[0].sourcePath, 'D:/x')
  assert.equal(b.plugins[1].portability, 'reinstall', 'portability is inferred for npm')
  assert.equal(b.plugins[2].origin, 'insert')
})

test('parseBundle tolerates a missing plugins field (older bundles)', () => {
  const b = parseBundle({ format: 'dsh-config-backup', version: 1, files: [] })
  assert.deepEqual(b.plugins, [])
})

test('preview and apply round-trip: create, unchanged, conflict, overwrite', async () => {
  const src = await srcFixture()
  const dst = await mkdtemp(join(tmpdir(), 'dsh-cb-dst-'))
  try {
    const inv = await inventory({ dshHome: src })
    const bundle = parseBundle(JSON.parse(JSON.stringify(await serializeBundle({ inventory: inv, selection: ALL }))))

    // empty target: all create
    const p1 = await previewImport(bundle, dst)
    assert.equal(p1.counts.create, 4)
    assert.equal(p1.counts.conflict, 0)

    // apply: all written
    const r1 = await applyImport({ bundle, targetHome: dst })
    assert.equal(r1.ok, true)
    assert.equal(r1.files.filter((f) => f.status === 'written').length, 4)
    assert.ok(await exists(join(dst, 'settings.yaml')))

    // unchanged
    const p2 = await previewImport(bundle, dst)
    assert.equal(p2.counts.unchanged, 4)

    // conflict
    await writeFile(join(dst, 'settings.yaml'), 'a: 999\n')
    const p3 = await previewImport(bundle, dst)
    assert.equal(p3.counts.conflict, 1)

    // conflict not overwritten → skipped, content preserved
    const r2 = await applyImport({ bundle, targetHome: dst })
    assert.equal(r2.files.find((f) => f.path === 'settings.yaml')!.status, 'skipped')
    assert.equal(await readFile(join(dst, 'settings.yaml'), 'utf8'), 'a: 999\n')

    // conflict overwritten → restored
    const r3 = await applyImport({ bundle, targetHome: dst, overwrite: { 'settings.yaml': true } })
    assert.equal(r3.files.find((f) => f.path === 'settings.yaml')!.status, 'written')
    assert.equal(await readFile(join(dst, 'settings.yaml'), 'utf8'), 'a: 1\n')
  } finally {
    await rm(src, { recursive: true, force: true })
    await rm(dst, { recursive: true, force: true })
  }
})

test('applyImport paths whitelist imports only the listed files', async () => {
  const src = await srcFixture()
  const dst = await mkdtemp(join(tmpdir(), 'dsh-cb-paths-'))
  try {
    const inv = await inventory({ dshHome: src })
    const bundle = parseBundle(JSON.parse(JSON.stringify(await serializeBundle({ inventory: inv, selection: ALL }))))

    const r = await applyImport({ bundle, targetHome: dst, paths: ['settings.yaml'] })
    assert.equal(r.ok, true)
    assert.equal(r.files.filter((f) => f.status === 'written').length, 1)
    assert.equal(r.files.find((f) => f.path === 'settings.yaml')!.status, 'written')
    assert.equal(r.files.filter((f) => f.status === 'skipped').length, 3)
    assert.ok(await exists(join(dst, 'settings.yaml')))
    assert.equal(await exists(join(dst, '.agent-presets', 'p1', 'preset.yml')), false)
  } finally {
    await rm(src, { recursive: true, force: true })
    await rm(dst, { recursive: true, force: true })
  }
})

test('applyImport rolls back overwritten files on failure', async () => {
  const dst = await mkdtemp(join(tmpdir(), 'dsh-cb-rollback-'))
  try {
    await writeFile(join(dst, 'settings.yaml'), 'orig\n')
    await mkdir(join(dst, 'blocked'), { recursive: true })

    const bundle = parseBundle({
      format: 'dsh-config-backup',
      version: 1,
      files: [
        { path: 'settings.yaml', sha256: 'a'.repeat(64), size: 4, content: Buffer.from('new\n').toString('base64') },
        { path: 'blocked', sha256: 'b'.repeat(64), size: 1, content: Buffer.from('z').toString('base64') },
      ],
    })

    const r = await applyImport({ bundle, targetHome: dst, overwrite: { 'settings.yaml': true } })
    assert.equal(r.ok, false)
    assert.equal(r.rolledBack, true)
    assert.equal(await readFile(join(dst, 'settings.yaml'), 'utf8'), 'orig\n')
  } finally {
    await rm(dst, { recursive: true, force: true })
  }
})
