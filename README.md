# dsh-config-backup

A [DeepSeek Harness](https://deepseek-harness.github.io/deepseek-harness/) bundle plugin that backs up and restores the portable configuration surface as a single JSON manifest: agent presets, skills, instructions, settings, profiles, credentials, and installed plugins.
> 项目还在建设初期，欢迎各位有需求的小伙伴和大神试用反馈，后续将逐步完善更新🫡🫡🫡
## Features

- **Inventory & export** — snapshot the portable config surface into one JSON bundle, downloadable from the Web UI.
- **Preview & selective import** — dry-run a bundle against the target home; every file is classified as `create` / `conflict` / `unchanged`, select what to import, and overwrite decisions are per-file.
- **Rollback on failure** — overwritten files are backed up and restored if any write fails.
- **Plugin portability** — installed plugins are classified as `reinstall` (npm/git, restored automatically) or `manual` (local `link:`, needs source migration), with export reminders and import guidance.
- **Credential safety** — `.credentials.yaml` is redacted by default (keys only); plaintext embedding is an explicit opt-in.

<img width="892" height="697" alt="image" src="https://github.com/user-attachments/assets/6025df88-3326-4a5c-91a3-fc580dcac061" />
<img width="892" height="885" alt="image" src="https://github.com/user-attachments/assets/572abce6-0718-40be-86ca-fa4652787a51" />

## Install

```sh
dsh plugin add dsh-config-backup
```

The package declares `dsh.bundle`, so `dsh` appends it to the profile's `dsh.profile.bundles` automatically. The host half registers the `export_config` tool plus the `/api/config-backup/*` routes; the client half adds a **Config backup** section under Settings.

## Usage

### Web UI

Open Settings → **Config backup**, then:

- **Export** — pick the sections to include, optionally include plaintext credentials, and download the bundle.
- **Import** — choose a `.json` bundle (or paste it), review the preview, select files, and apply.

### Tool

The host also registers an `export_config` tool that inventories the current config surface (credential values always redacted) for agent-driven inspection.

## What gets exported

| Section | Source | Notes |
|---|---|---|
| Agent presets | `~/.dsh/.agent-presets/<id>/` | full preset files |
| Skills | `~/.dsh/skills/<name>/` | full skill files |
| Instructions | `~/.dsh/AGENTS.md` + `~/.dsh/instructions/` | |
| Settings | `~/.dsh/settings.yaml` | |
| Credentials | `~/.dsh/.credentials.yaml` | keys only by default |
| Profiles | `~/.dsh/profiles/<name>/` | `package.json`, `cordis.patch.yml`, `pnpm-lock.yaml`, … (node_modules excluded) |
| Plugins | profile deps + `cordis.patch.yml` inserts | classified by portability |

## Plugin restoration

On import, each bundled plugin is classified:

- **reinstall** (npm/git) — its declaration is restored and it is fetched again by `pnpm install`.
- **manual** (local `link:`) — the plugin is local/development and cannot be reinstalled from a registry; import lists its original source path and asks you to copy the source folder back and update the `link:` path before running `pnpm install`.

Import restores the declaration files (`package.json`, `cordis.patch.yml`, `pnpm-lock.yaml`) but **does not run `pnpm install` for you** — that stays an explicit, user-run step.

## Credentials safety

`.credentials.yaml` values are never embedded by default; the bundle records only the key names with a redaction placeholder. "Include plaintext credential values" is an explicit export-time opt-in, and importing plaintext credentials is a separate opt-in that overwrites the target `.credentials.yaml`.

## Known limitations

- **Same-machine round-trip** exports and imports on the same home report every file as `unchanged` (nothing to do), which is expected but can look like "nothing selectable".
- **Local `link:` plugins** are not portable: their `link:` path is machine-specific, so cross-machine restore requires manual source migration.
- **`pnpm install` is not automated** during import; plugin re-install is a guided, manual step.
- **Plugin-owned top-level files** (e.g. `dsh-ssh.json`) are not yet part of the portable surface.

## Development

```sh
pnpm install
pnpm build        # tsdown (host + client) then tsc types
pnpm typecheck
pnpm test         # node --test
```

## License

MIT
