# Data backup

Backs up and restores the DeepSeek Harness user-data home as ordinary zip archives.

## What a backup contains

Everything under the Harness home (`~/.dsh` by default, `$DSH_HOME` when set), except:

- `dsh-runtimes/`: downloaded language runtimes, which are reinstallable and very large.
- `backups/` (or the custom backup location): the backups themselves.
- any `node_modules` directory: installed plugin packages, which are code rather than data.
- the built-in browser's regenerable caches under `insider-browser/profile` (HTTP cache, code cache, GPU caches, service-worker cache, downloaded optimization models, crash reports). Its cookies, logins, preferences, and local storage stay in the backup.

That leaves session logs, projections, workspaces registry, settings, credentials, attachments, and every profile's `cordis.patch.yml` — the files that hold what a user configured and what an agent did.

Every archive carries a `dsh-backup.json` manifest with its format version, creation time, and the Harness home it was taken from. Files that cannot be read (for example a log held open by the running process) are skipped and reported instead of failing the backup.

## Manual backup

The **Back up** button at the bottom of the sidebar opens a dialog:

1. **Save location** — empty means the backup directory (`<home>/backups` by default); **Choose location** opens the system directory picker.
2. **File name** — prefilled with a timestamped name; keep the `.zip` suffix.
3. **Start backup** writes the archive and reports its absolute path. A banner confirms the result.

## Restore

Settings → **Backup and restore** → **Restore**:

1. Choose a zip archive produced by this plugin.
2. **Start restore** first writes the current data to `<backup dir>/dsh-backup-before-restore-<timestamp>.zip`, then writes the archive back over the Harness home.
3. The page reports how many files were written and the path of the pre-restore backup.

Restoring merges: every file in the archive is written, and files the archive no longer holds are pruned inside the directories it covers. Installed plugin packages (`node_modules`) and top-level files the archive does not describe are left alone, so a restore never breaks the running installation. Files held open by the running process may fail to write; those are listed in the result.

Restart DSH after a restore so every service reloads the restored data.

## Automatic backup

Settings → **Backup and restore** → **Automatic backup**:

- **Enable automatic backup** — the scheduled run.
- **Backup interval (minutes)** — 1 to 43200. An interval longer than the previous automatic backup's age triggers one catch-up run about a minute after DSH starts.
- **Backups to keep** — every run removes the oldest automatic backups beyond this limit. Manual and pre-restore backups are never removed.
- **Backup save location** — empty uses `<home>/backups`; **Choose directory** fills in a system-picked directory.

Every completed automatic backup raises a banner (`Automatic backup succeeded` in English) at the top of the page in every open DSH page. A failed run raises a warning banner with the reason.

## Limitations

- Backups are written by the Host process; the dialog's directory picker needs a browser that supports the system picker, and the path can always be typed instead.
- A single archive must stay below 4 GiB and 65535 entries (no ZIP64 support).
- Restores take effect for data the running process re-reads; restart DSH for a complete reload.
- Workspace files are never part of a backup, by design.