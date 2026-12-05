# dsh-auto-backup

[English](README.md) · [简体中文](README.zh.md)

A [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) Web GUI plugin that packs the Harness home (`~/.dsh`) into zip archives, restores it, and keeps a rolling set of scheduled automatic backups.

Everything runs inside DSH: no runtime dependencies, no external build, and the archives are ordinary `.zip` files you can open with any unzip tool.

## Features

- **Back up now** — a button at the bottom of the sidebar opens a dialog with a save location, a timestamped file name, and a result banner showing the absolute path.
- **Restore** — Settings → *Backup and restore* → *Restore*: pick an archive produced by this plugin; the current data is archived automatically first, then the archive is written back.
- **Automatic backup** — enable it in the same settings page, choose the interval (1–43200 minutes), how many copies to keep, and where to save them. Every run prunes older automatic archives down to the limit.
- **Completion toast** — each finished automatic backup raises a toast at the top of every open DSH page, pushed from the Host over a live event stream.
- **Bilingual** UI (Chinese and English), theme-aware styling.

## What a backup contains

Everything under the Harness home — sessions, projects and projections, settings, credentials, attachments, the workspaces registry, and every profile's plugin configuration — except:

| Skipped | Why |
| --- | --- |
| `dsh-runtimes/` | downloaded language runtimes: large and reinstallable |
| the backup directory itself | the archives |
| any `node_modules` | installed plugin packages are code, not data |
| regenerable browser caches under `insider-browser/profile` (HTTP, code and GPU caches, service-worker cache, downloaded optimization models, crash reports) | rebuildable; cookies, logins, preferences and local storage stay in the backup |

Workspace files are never included: they live outside the Harness home.

Every archive carries a `dsh-backup.json` manifest with the format version, the creation time, and the home it was taken from. Files that cannot be read (for example a log the running process holds open) are skipped and reported instead of failing the whole run.

## Install

Requires DSH with the Web app bundle (`dsh web`), and `pnpm` as used by `dsh plugin`.

From GitHub:

```sh
dsh plugin --profile web add github:qwunros/dsh-auto-backup
```

From a local checkout:

```sh
dsh plugin --profile web add ./dsh-auto-backup
```

Or use the GUI: Settings → *Plugins* → add plugin, and enter `https://github.com/qwunros/dsh-auto-backup`.

Then restart `dsh web` so the new bundle is composed into the Web GUI.

Remove it with:

```sh
dsh plugin --profile web remove @local/dsh-data-backup
```

## Use

### Manual backup

Click **Back up** at the bottom of the sidebar. The dialog proposes `~/.dsh/backups` and a timestamped file name; both can be changed, and **Choose location** opens the system directory picker. **Start backup** writes the archive and reports its full path.

### Restore

Settings → *Backup and restore* → **Restore**:

1. Choose a `.zip` produced by this plugin.
2. **Start restore** first writes the current data to `<backup dir>/dsh-backup-before-restore-<timestamp>.zip`, then writes the archive back.
3. The page reports how many files were written and where the pre-restore archive is.

A restore merges: every file in the archive is written, and stale files inside the directories the archive covers are pruned. Installed packages (`node_modules`) and top-level data the archive does not describe are left alone, so a restore cannot break the running installation. Restart DSH afterwards so every service reloads the restored data.

### Automatic backup

Settings → *Backup and restore* → **Automatic backup**:

- **Enable automatic backup** — turns the schedule on.
- **Backup interval** — minutes, 1 to 43200. If the newest automatic archive is already older than the interval when DSH starts, one catch-up run happens about a minute after start.
- **Backups to keep** — older automatic archives beyond the limit are deleted after each run. Manual and pre-restore archives are never touched.
- **Backup save location** — empty means `<home>/backups`.

Each completed run posts **Automatic backup succeeded** at the top of the page; a failed run posts a warning with the reason.

## Security

An archive contains `.credentials.yaml`, so it holds provider API keys, session secrets, and browser cookies. Treat backups as secrets: keep them off shared drives and never commit them. This repository's `.gitignore` already excludes `*.zip` and `backups/`.

The plugin exposes its routes under `/api/dsh-data-backup` through DSH's own Connection service, so it inherits whatever authentication the Web GUI uses, and no listener is opened.

## How it works

| Half | File | Role |
| --- | --- | --- |
| Host | `index.js`, `lib/` | registers the `/api/dsh-data-backup/{state,config,run,restore,events}` routes, owns the settings file, the timer, retention, and the NDJSON event stream |
| Client | `client.js` | renders the sidebar button, the backup dialog, the settings page and the toast; talks to the Host with `fetch`/`XMLHttpRequest` and never imports Host code |

The zip format is implemented from scratch in `lib/zip.js` on `node:zlib` (deflate, CRC-32, data descriptors, UTF-8 names), which is why there is no dependency tree at all.

The Host half deliberately imports only `node:` builtins: a profile plugin cannot reliably resolve the running installation's `@deepseek-ai/*` packages, so everything it needs from DSH arrives through the Cordis context.

Settings live in `<home>/dsh-data-backup.json`; DSH itself is never modified by an install.

## Repository layout

```
.
├── index.js            Host half: routes, settings, scheduler, event stream
├── client.js           Web half: slots, dialog, settings page, toast, styles
├── lib/
│   ├── backup.js       collect, archive, restore, retention, configuration
│   └── zip.js          dependency-free zip writer and reader
├── locale/             zh / en dictionaries and plugin metadata
├── docs/DETAIL.md      behavior and limitations, shown in the plugin detail page
├── cordis.patch.yml    bundle patch that inserts the plugin row
├── icon.svg            plugin icon
└── test/               Host and archive test suites, run with Node
```

## Development

No install step is needed; the plugin uses only Node builtins.

```sh
npm test
```

or run the suites directly:

```sh
node test/backup.test.mjs   # zip round trip, exclusions, restore, retention, config
node test/host.test.mjs     # routes, settings, manual backup, restore, event stream
```

To try a local change while a `dsh web` instance is running, either restart it or toggle the plugin in Settings → *Plugins*, which recomposes the bundle and loads a fresh module generation.

## Limitations

- Archives must stay below 4 GiB and 65,535 entries: the writer does not implement ZIP64.
- Restores take effect for data the running process re-reads; restart DSH for a complete reload. Files the process holds open may fail to write and are listed in the result.
- The directory picker needs a browser that supports the system picker; a path can always be typed instead.
- Tested against DSH 0.2.2-rc.5.

## License

MIT © Cozylime
