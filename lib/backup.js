/**
 * Backup and restore of the DeepSeek Harness user-data home: which files a
 * backup carries, how an archive is written and verified, and how it is put
 * back. The zip format itself lives in ./zip.js.
 *
 * @module ./backup.js
 */

import { mkdir, open, readFile, readdir, rm, rmdir, stat, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { ZipReader, ZipWriter } from './zip.js'

/** Manifest entry at the root of every archive this plugin writes. */
export const MANIFEST_NAME = 'dsh-backup.json'
export const MANIFEST_FORMAT = 'dsh-backup'
export const MANIFEST_VERSION = 1
/** Default backup location inside the home; never part of a backup itself. */
export const BACKUP_DIR_NAME = 'backups'
export const AUTO_PREFIX = 'dsh-auto-backup-'
export const MANUAL_PREFIX = 'dsh-backup-'
export const PRE_RESTORE_PREFIX = 'dsh-backup-before-restore-'
/** Largest archive a restore upload may carry. */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024
/** Largest single entry a restore inflates into memory. */
export const MAX_ENTRY_BYTES = 512 * 1024 * 1024
/** Largest number of entries a restore accepts. */
export const MAX_ENTRIES = 500000
/** Top-level home entries a backup never carries. */
export const EXCLUDED_TOP_LEVEL = ['dsh-runtimes', BACKUP_DIR_NAME]

function expandHome(path) {
  if (path === '~') return homedir()
  if (path.startsWith('~/') || path.startsWith('~\\')) return join(homedir(), path.slice(2))
  return path
}

/** Resolve the Harness home: an explicit value, then `$DSH_HOME`, then `~/.dsh`. */
export function resolveHome(configured, env = process.env) {
  const fromEnv = env.DSH_HOME
  const selected = configured ?? (fromEnv !== undefined && fromEnv.trim().length > 0 ? fromEnv : join(homedir(), '.dsh'))
  return resolve(expandHome(selected.trim()))
}

/** Default configuration of the automatic backup. */
export function defaultConfig() {
  return { autoEnabled: false, intervalMinutes: 60, keep: 10, dir: '' }
}

/** Merge stored configuration over the defaults, dropping values of the wrong shape. */
export function normalizeConfig(raw) {
  const defaults = defaultConfig()
  const source = typeof raw === 'object' && raw !== null ? raw : {}
  const interval = Math.floor(Number(source.intervalMinutes))
  const keep = Math.floor(Number(source.keep))
  return {
    autoEnabled: source.autoEnabled === true,
    intervalMinutes: Number.isFinite(interval) && interval >= 1 && interval <= 1440 * 30 ? interval : defaults.intervalMinutes,
    keep: Number.isFinite(keep) && keep >= 1 && keep <= 1000 ? keep : defaults.keep,
    dir: typeof source.dir === 'string' ? source.dir.trim() : defaults.dir,
  }
}

/** Validate a configuration patch from the UI; returns the normalized fields or throws with a code. */
export function validateConfigPatch(patch) {
  const source = typeof patch === 'object' && patch !== null ? patch : {}
  const next = {}
  if ('autoEnabled' in source) {
    if (typeof source.autoEnabled !== 'boolean') throw Object.assign(new Error('autoEnabled must be a boolean'), { code: 'invalid-config' })
    next.autoEnabled = source.autoEnabled
  }
  if ('intervalMinutes' in source) {
    const value = Math.floor(Number(source.intervalMinutes))
    if (!Number.isFinite(value) || value < 1 || value > 1440 * 30) {
      throw Object.assign(new Error('intervalMinutes must be an integer between 1 and 43200'), { code: 'invalid-config' })
    }
    next.intervalMinutes = value
  }
  if ('keep' in source) {
    const value = Math.floor(Number(source.keep))
    if (!Number.isFinite(value) || value < 1 || value > 1000) {
      throw Object.assign(new Error('keep must be an integer between 1 and 1000'), { code: 'invalid-config' })
    }
    next.keep = value
  }
  if ('dir' in source) {
    if (typeof source.dir !== 'string') throw Object.assign(new Error('dir must be a string'), { code: 'invalid-config' })
    const trimmed = source.dir.trim()
    if (trimmed.length > 1000) throw Object.assign(new Error('dir is too long'), { code: 'invalid-config' })
    next.dir = trimmed
  }
  return next
}

/** The directory automatic and pre-restore backups go to. */
export function resolveBackupDir(config, home) {
  return config.dir === '' ? join(home, BACKUP_DIR_NAME) : resolve(expandHome(config.dir))
}

/**
 * Chromium stores regenerable caches and model downloads in the built-in
 * browser's profile; only the parts holding user state (cookies, logins,
 * preferences, local storage) belong in a backup.
 */
const VOLATILE_BROWSER_SEGMENTS = new Set([
  'Cache', 'Code Cache', 'GPUCache', 'DawnCache', 'DawnGraphiteCache', 'DawnWebGPUCache',
  'GrShaderCache', 'ShaderCache', 'GraphiteDawnCache', 'optimization_guide_model_store',
  'Crashpad', 'Service Worker', 'segmentation_platform', 'component_crx_cache',
  'extensions_crx_cache', 'Safe Browsing',
])
const VOLATILE_BROWSER_FILE = /^(BrowserMetrics|DIPS)|\.(pma|log|dmp)$/i

/** Whether a home-relative path (forward slashes) is left out of every backup. */
export function isExcluded(relative) {
  const parts = relative.split('/')
  if (EXCLUDED_TOP_LEVEL.includes(parts[0])) return true
  if (parts.includes('node_modules')) return true
  if (parts[0] === 'insider-browser') {
    if (parts.some((part) => VOLATILE_BROWSER_SEGMENTS.has(part))) return true
    if (VOLATILE_BROWSER_FILE.test(parts[parts.length - 1])) return true
  }
  return false
}

/**
 * List every file and directory under `home` that a backup carries.
 * Unreadable directories are reported in `warnings` instead of failing the backup.
 * @param home - absolute Harness home.
 * @param excludeDirs - additional absolute directories never descended into.
 */
export async function collectEntries(home, excludeDirs = []) {
  const files = []
  const directories = []
  const warnings = []
  async function walk(relative) {
    const absolute = relative === '' ? home : join(home, relative)
    let items
    try {
      items = await readdir(absolute, { withFileTypes: true })
    } catch (error) {
      warnings.push({ name: relative, error: error.message })
      return
    }
    for (const item of items) {
      const child = relative === '' ? item.name : `${relative}/${item.name}`
      if (isExcluded(child)) continue
      const absoluteChild = join(home, child)
      if (excludeDirs.includes(absoluteChild)) continue
      if (item.isDirectory()) {
        directories.push(child)
        await walk(child)
      } else if (item.isFile()) {
        try {
          const details = await stat(absoluteChild)
          files.push({ relative: child, absolute: absoluteChild, size: details.size, mtime: details.mtime })
        } catch (error) {
          warnings.push({ name: child, error: error.message })
        }
      }
    }
  }
  await walk('')
  return { files, directories, warnings }
}

/** Compact timestamp for file names: `YYYYMMDD-HHmmss` in local time. */
export function timestamp(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

/** File name of one backup archive. */
export function backupFileName(prefix, date = new Date()) {
  return `${prefix}${timestamp(date)}.zip`
}

/** Read the manifest of an opened archive; throws when the archive is not one of ours. */
export async function readManifest(reader) {
  const entry = reader.entries.find((candidate) => candidate.name === MANIFEST_NAME)
  if (entry === undefined) throw new Error('not a DSH data backup: manifest missing')
  let manifest
  try {
    manifest = JSON.parse((await reader.readEntry(entry)).toString('utf8'))
  } catch (error) {
    throw new Error(`not a DSH data backup: manifest unreadable (${error.message})`)
  }
  if (typeof manifest !== 'object' || manifest === null || manifest.format !== MANIFEST_FORMAT) {
    throw new Error('not a DSH data backup: manifest format unknown')
  }
  if (manifest.version !== MANIFEST_VERSION) throw new Error(`unsupported backup version ${String(manifest.version)}`)
  return manifest
}

/**
 * Write one backup archive of `home` to `path`.
 * Files that cannot be read are skipped and counted, so a locked log never fails the whole backup.
 * @param options.home - absolute Harness home.
 * @param options.path - absolute archive path to create.
 * @param options.excludeDirs - absolute directories inside `home` left out of the archive.
 * @param options.log - sink for skipped files.
 */
export async function createBackup({ home, path, excludeDirs = [], log = () => {} }) {
  const started = Date.now()
  await mkdir(dirname(path), { recursive: true })
  const { files, directories, warnings } = await collectEntries(home, excludeDirs)
  for (const warning of warnings) log(`backup: cannot read ${warning.name}: ${warning.error}`)
  const writer = await ZipWriter.create(path)
  let skipped = 0
  try {
    const manifest = {
      format: MANIFEST_FORMAT,
      version: MANIFEST_VERSION,
      createdAt: new Date().toISOString(),
      home,
      fileCount: files.length,
      excludes: [...EXCLUDED_TOP_LEVEL, '**/node_modules'],
    }
    await writer.addBuffer(MANIFEST_NAME, Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'))
    for (const directory of directories) {
      try {
        await writer.addDirectory(`${directory}/`)
      } catch (error) {
        skipped += 1
        log(`backup: skipped directory ${directory}: ${error.message}`)
      }
    }
    for (const file of files) {
      try {
        await writer.addFile(file.relative, file.absolute, file.mtime, file.size)
      } catch (error) {
        skipped += 1
        log(`backup: skipped ${file.relative}: ${error.message}`)
      }
    }
    await writer.close()
  } catch (error) {
    await writer.abandon()
    await rm(path, { force: true })
    throw error
  }
  const { size } = await stat(path)
  return { path, bytes: size, fileCount: files.length - skipped, skipped, durationMs: Date.now() - started }
}

/** Normalize an archive path to a safe home-relative path, or null when it could escape the home. */
export function safeEntryName(name) {
  if (name.length === 0 || name.includes('\0') || name.includes('\\')) return null
  const isDirectory = name.endsWith('/')
  const body = isDirectory ? name.slice(0, -1) : name
  if (body.length === 0) return null
  if (/^[A-Za-z]:/.test(body)) return null
  const parts = body.split('/')
  for (const part of parts) {
    if (part === '' || part === '.' || part === '..' || part.includes(':')) return null
  }
  return isDirectory ? `${body}/` : body
}

/**
 * Put an opened archive back over `home`.
 *
 * The merge keeps everything the archive does not describe — most importantly
 * each profile's installed `node_modules` — and still leaves the live data
 * matching the backup: every entry the archive holds is written, then files and
 * empty directories the archive no longer lists are pruned inside the
 * top-level directories it covers. Files a running process holds open may fail
 * to write; they are reported, not fatal.
 */
export async function extractBackup({ reader, home, excludeDirs = [], log = () => {} }) {
  if (reader.entries.length > MAX_ENTRIES) throw new Error(`the archive has too many entries (more than ${MAX_ENTRIES})`)
  const entries = []
  const covered = new Set()
  for (const entry of reader.entries) {
    const safe = safeEntryName(entry.name)
    if (safe === null) throw new Error(`the archive holds an unsafe path: ${entry.name}`)
    if (safe === MANIFEST_NAME) continue
    entries.push({ entry, safe })
    covered.add(safe.split('/')[0])
  }
  const archiveNames = new Set(entries.map((item) => item.safe))
  const excluded = new Set(excludeDirs.map((dir) => resolve(dir)))

  const restored = []
  const failed = []
  const ensureDirectory = async (target, relative) => {
    try {
      await mkdir(target, { recursive: true })
      return true
    } catch (error) {
      // A file where the archive expects a directory: replace it unless excluded.
      if (relative.split('/').some((part) => part === 'node_modules')) return false
      await rm(target, { force: true, recursive: true })
      try {
        await mkdir(target, { recursive: true })
        return true
      } catch {
        failed.push({ name: relative, error: error.message })
        return false
      }
    }
  }

  for (const { entry, safe } of entries) {
    const target = join(home, safe)
    if (entry.isDirectory) {
      await ensureDirectory(target, safe)
      restored.push(safe)
      continue
    }
    if (entry.uncompressedSize > MAX_ENTRY_BYTES) {
      failed.push({ name: safe, error: 'entry too large' })
      continue
    }
    try {
      const data = await reader.readEntry(entry)
      const parent = dirname(target)
      if (!(await ensureDirectory(parent, dirname(safe)))) {
        failed.push({ name: safe, error: 'the parent directory could not be created' })
        continue
      }
      const current = await stat(target).catch(() => undefined)
      if (current !== undefined && current.isDirectory()) await rm(target, { recursive: true, force: true })
      await writeFile(target, data)
      restored.push(safe)
    } catch (error) {
      failed.push({ name: safe, error: error.message })
      log(`restore: failed ${safe}: ${error.message}`)
    }
  }

  // Prune what the backup no longer holds, inside the directories it covers.
  const prune = async (relative) => {
    let items
    try {
      items = await readdir(join(home, relative), { withFileTypes: true })
    } catch {
      return
    }
    for (const item of items) {
      const child = `${relative}/${item.name}`
      if (isExcluded(child)) continue
      const absolute = join(home, child)
      if (excluded.has(resolve(absolute))) continue
      if (item.isDirectory()) {
        await prune(child)
        if (!archiveNames.has(`${child}/`)) {
          // rmdir refuses a directory that still holds an excluded path, such as node_modules.
          await rmdir(absolute).catch(() => undefined)
        }
        continue
      }
      if (!archiveNames.has(child)) await rm(absolute, { force: true }).catch((error) => {
        log(`restore: could not remove ${child}: ${error.message}`)
      })
    }
  }
  for (const top of covered) {
    if (EXCLUDED_TOP_LEVEL.includes(top)) continue
    if (excluded.has(resolve(join(home, top)))) continue
    await prune(top)
  }

  return { restored: restored.length, failed }
}

/** Names of backup archives with `prefix` in `dir`, newest first. */
export async function listBackups(dir, prefix) {
  let names
  try {
    names = await readdir(dir)
  } catch {
    return []
  }
  const matches = []
  for (const name of names) {
    if (!name.startsWith(prefix) || !name.endsWith('.zip')) continue
    try {
      const details = await stat(join(dir, name))
      if (details.isFile()) matches.push({ name, path: join(dir, name), mtimeMs: details.mtimeMs, bytes: details.size })
    } catch {
      // A file removed between listing and statting is not a backup candidate.
    }
  }
  return matches.sort((left, right) => right.mtimeMs - left.mtimeMs)
}

/** Delete automatic backups beyond the newest `keep`; returns the removed paths. */
export async function applyRetention(dir, keep) {
  const backups = await listBackups(dir, AUTO_PREFIX)
  const removed = []
  for (const backup of backups.slice(Math.max(0, keep))) {
    try {
      await rm(backup.path, { force: true })
      removed.push(backup.path)
    } catch {
      // A backup that cannot be removed now is retried after the next run.
    }
  }
  return removed
}

/**
 * Stream a request body into a private temporary file, bounded by `limit`
 * bytes. Returns the path and byte count, or undefined when the body is
 * too large (the partial file is removed).
 */
export async function bufferUpload(request, limit) {
  const path = join(tmpdir(), `dsh-backup-upload-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.zip`)
  const handle = await open(path, 'wx')
  try {
    let total = 0
    const declared = Number(request.headers.get('content-length') ?? Number.NaN)
    if (declared > limit) {
      await request.body?.cancel()
      return undefined
    }
    if (request.body !== null) {
      const reader = request.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        total += value.byteLength
        if (total > limit) {
          await reader.cancel()
          return undefined
        }
        let written = 0
        while (written < value.byteLength) {
          const { bytesWritten } = await handle.write(value, written, value.byteLength - written)
          written += bytesWritten
        }
      }
    }
    return { path, bytes: total }
  } finally {
    await handle.close()
  }
}

/** Remove a temporary upload, ignoring errors. */
export async function discardUpload(path) {
  if (path !== undefined) await rm(path, { force: true })
}

/** Describe a path for logs and results without exposing the user profile twice. */
export function fileNameOf(path) {
  return basename(path)
}

/** Read a JSON file, returning undefined when it is missing or malformed. */
export async function readJsonFile(path) {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return undefined
  }
}
