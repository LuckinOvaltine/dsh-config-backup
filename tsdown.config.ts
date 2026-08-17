/**
 * dsh-config-backup build faces:
 * 1. Node ESM host half (lib/index.mjs), @deepseek-ai/* never bundled.
 * 2. Browser CJS client bundle (lib/client.js) handed to `window.__ModuleLoader__`
 *    (closure factory resolving externals through the injected `require`).
 * Both land in lib/; tsc (run after) emits lib/types/*.d.ts.
 */

/** Platform seed-table module specifiers the client bundle resolves via the loader. */
const CLIENT_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-web-react',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-schema-form',
  '@deepseek-ai/dsh-client-runtime/client',
]

export default [
  {
    name: 'dsh-config-backup',
    entry: ['src/index.ts'],
    format: 'esm',
    platform: 'node',
    target: 'es2024',
    outDir: 'lib',
    clean: true,
    dts: false,
    deps: {
      neverBundle: ['@deepseek-ai/cordis', '@deepseek-ai/dsh-tools'],
    },
  },
  {
    name: 'dsh-config-backup/client',
    entry: { client: 'src/client/index.ts' },
    outDir: 'lib',
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    dts: false,
    // The node-half above already cleaned lib/; never re-clean or index.mjs is lost.
    clean: false,
    // Resolve only the platform seed table at runtime; type-only
    // @deepseek-ai/dsh-client-* imports are erased and never reach the bundler.
    deps: {
      neverBundle: CLIENT_EXTERNALS,
    },
    outputOptions: {
      entryFileNames: 'client.js',
      banner: 'window.__ModuleLoader__.load({ id: "dsh-config-backup", factory: (require) => {',
      footer: 'return module.exports; } });',
      intro: 'var module = { exports: {} }; var exports = module.exports;',
    },
  },
]
