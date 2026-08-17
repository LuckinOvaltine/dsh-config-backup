import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { inventory } from '../src/inventory.ts'
import { resolveDshHome } from '../src/paths.ts'
import { extractCredentialKeys, REDACTED_PLACEHOLDER } from '../src/redact.ts'

const FIXED_NOW = new Date('2024-01-02T03:04:05.000Z')

async function fixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-cb-'))
  await mkdir(join(root, '.agent-presets', 'my-preset', 'skills', 'foo'), { recursive: true })
  await mkdir(join(root, 'skills', 'my-skill'), { recursive: true })
  await mkdir(join(root, 'instructions'), { recursive: true })
  await mkdir(join(root, 'profiles', 'web', 'node_modules', 'x'), { recursive: true })
  await mkdir(join(root, 'profiles', 'node_modules', 'dep'), { recursive: true })
  await mkdir(join(root, 'sessions', 's1'), { recursive: true })
  await mkdir(join(root, 'storages'), { recursive: true })

  await writeFile(join(root, '.agent-presets', 'my-preset', 'preset.yml'), 'name: My Preset\norder: 3\n')
  await writeFile(join(root, '.agent-presets', 'my-preset', 'agent.cordis.yml'), 'plugins: []\n')
  await writeFile(join(root, '.agent-presets', 'my-preset', 'skills', 'foo', 'SKILL.md'), '# Foo\n')
  await writeFile(join(root, '.agent-presets', 'my-preset', 'tool-bootstrap.mjs'), 'export {}\n')
  await writeFile(join(root, 'skills', 'my-skill', 'SKILL.md'), '# My Skill\n')
  await writeFile(join(root, 'instructions', 'CodeMentor.toml'), '[mentor]\n')
  await writeFile(join(root, 'AGENTS.md'), '# global rules\n')
  await writeFile(join(root, 'settings.yaml'), 'agent-default-model:\n  model: x\n')
  await writeFile(join(root, '.credentials.yaml'), 'DEEPSEEK_API_KEY: sk-secret-123\n')
  await writeFile(
    join(root, 'profiles', 'web', 'package.json'),
    JSON.stringify({
      name: 'dsh-profile-web',
      dependencies: {
        'my-link': 'link:./nonexistent',
        'my-git': 'https://github.com/x/y/archive/refs/tags/v1.0.0.tar.gz',
        'my-npm': '^1.2.3',
      },
      dsh: { profile: { bundles: ['my-link', 'my-git', 'my-npm'] } },
    }),
  )
  await writeFile(
    join(root, 'profiles', 'web', 'cordis.patch.yml'),
    [
      '- insert:',
      '    - id: my-insert',
      "      name: 'my-insert-plugin'",
      '    - id: my-link',
      "      name: 'my-link'",
    ].join('\n') + '\n',
  )
  await writeFile(join(root, 'profiles', 'web', 'node_modules', 'x', 'index.js'), '// dep\n')
  await writeFile(join(root, 'profiles', 'node_modules', 'dep', 'index.js'), '// hoisted dep\n')
  await writeFile(join(root, 'sessions', 's1', 'session.jsonl.zstd'), 'binary')
  await writeFile(join(root, 'storages', 'workspace.json'), '{}')
  return root
}

test('resolveDshHome uses $DSH_HOME and falls back to ~/.dsh', () => {
  assert.equal(resolveDshHome({}), join(homedir(), '.dsh'))
  assert.equal(resolveDshHome({ DSH_HOME: 'C:/custom' }), 'C:/custom')
})

test('extractCredentialKeys returns top-level keys only', () => {
  assert.deepEqual(extractCredentialKeys('A: 1\nB: two\n# comment\n  nested: x\n'), ['A', 'B'])
})

test('inventory enumerates the portable config surface and redacts credentials', async () => {
  const root = await fixture()
  try {
    const inv = await inventory({ dshHome: root, now: FIXED_NOW })

    assert.equal(inv.formatVersion, 1)
    assert.equal(inv.exportedAt, FIXED_NOW.toISOString())

    // agent presets
    assert.equal(inv.agentPresets.length, 1)
    const preset = inv.agentPresets[0]
    assert.equal(preset.id, 'my-preset')
    assert.equal(preset.name, 'My Preset')
    assert.equal(preset.order, 3)
    assert.deepEqual(
      preset.files.map((f) => f.relPath).sort(),
      ['agent.cordis.yml', 'preset.yml', 'skills/foo/SKILL.md', 'tool-bootstrap.mjs'].sort(),
    )

    // skills
    assert.equal(inv.skills.length, 1)
    assert.equal(inv.skills[0].name, 'my-skill')
    assert.deepEqual(inv.skills[0].files.map((f) => f.relPath), ['SKILL.md'])

    // instructions (AGENTS.md at root + instructions/* share the dshHome root)
    assert.deepEqual(
      inv.instructions.map((f) => f.relPath).sort(),
      ['AGENTS.md', 'instructions/CodeMentor.toml'],
    )

    // settings
    assert.ok(inv.settings)
    assert.equal(inv.settings!.relPath, 'settings.yaml')

    // credentials redacted (strategy B)
    assert.equal(inv.credentials.exists, true)
    assert.equal(inv.credentials.redacted, true)
    assert.deepEqual(inv.credentials.entries, [{ key: 'DEEPSEEK_API_KEY', placeholder: REDACTED_PLACEHOLDER }])
    assert.ok(!JSON.stringify(inv).includes('sk-secret-123'), 'plaintext secret must not leak')

    // profiles
    assert.equal(inv.profiles.length, 1)
    const profile = inv.profiles[0]
    assert.equal(profile.name, 'web')
    assert.ok(!profile.files.some((f) => f.relPath.includes('node_modules')), 'node_modules must be skipped')
    assert.deepEqual(profile.bundles, ['my-link', 'my-git', 'my-npm'])
    assert.deepEqual(Object.keys(profile.dependencies).sort(), ['my-git', 'my-link', 'my-npm'])

    // link plugin classification (strategy a)
    const byName = Object.fromEntries(profile.linkPlugins.map((l) => [l.name, l]))
    assert.equal(byName['my-link'].kind, 'link')
    assert.equal(byName['my-link'].resolvable, false)
    assert.ok(byName['my-link'].warning)
    assert.equal(byName['my-git'].kind, 'git')
    assert.equal(byName['my-npm'].kind, 'npm')

    // plugins section: merged deps + cordis.patch.yml inserts, classified by portability
    const pluginByName = Object.fromEntries(inv.plugins.map((p) => [p.name, p]))
    assert.equal(pluginByName['my-link'].portability, 'manual')
    assert.equal(pluginByName['my-link'].sourcePath, './nonexistent')
    assert.equal(pluginByName['my-git'].portability, 'reinstall')
    assert.equal(pluginByName['my-npm'].portability, 'reinstall')
    assert.equal(pluginByName['my-insert-plugin'].origin, 'insert')
    assert.equal(pluginByName['my-insert-plugin'].portability, 'reinstall')
    assert.equal(inv.plugins.filter((p) => p.name === 'my-link').length, 1, 'insert row must not duplicate a dependency')

    // excluded paths
    const excludedPaths = inv.excluded.map((e) => e.path)
    assert.ok(excludedPaths.some((p) => p.endsWith('sessions')))
    assert.ok(excludedPaths.some((p) => p.endsWith('storages')))
    assert.ok(excludedPaths.some((p) => p.endsWith(join('profiles', 'web', 'node_modules'))))
    assert.ok(!excludedPaths.some((p) => p.endsWith(join('profiles', 'node_modules'))), 'hoisted node_modules is not a profile')

    // file hashes present and stable
    for (const f of preset.files) {
      assert.equal(f.sha256.length, 64)
      assert.ok(f.size > 0)
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
