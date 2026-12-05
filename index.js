/**
 * Host half of `@local/dsh-data-backup`: archives the DeepSeek Harness
 * user-data home into zip files, restores from them, and runs the scheduled
 * automatic backup. The browser half reaches these operations over the
 * Connection `/api` routes registered below; it never imports this module.
 *
 * Only `node:` builtins are imported. A profile plugin cannot resolve the
 * running installation's `@deepseek-ai/*` packages reliably (a stale global
 * copy can win module resolution), so everything this plugin needs from the
 * Harness is read from the filesystem and from the Cordis context.
 *
 * @module @local/dsh-data-backup
 */

import { mkdir, rename, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import {
  AUTO_PREFIX, MANUAL_PREFIX, MAX_UPLOAD_BYTES, PRE_RESTORE_PREFIX, applyRetention, backupFileName,
  bufferUpload, createBackup, discardUpload, extractBackup, listBackups, normalizeConfig, readJsonFile,
  readManifest, resolveBackupDir, resolveHome, timestamp, validateConfigPatch,
} from './lib/backup.js'
import { ZipReader } from './lib/zip.js'

/** Every route of this plugin lives below this prefix. */
const ROUTE_BASE = '/api/dsh-data-backup'
/** Delay before the catch-up run, so a restart does not archive mid-startup. */
const CATCH_UP_DELAY_MS = 60_000
/** Keep-alive comment interval of the event stream. */
const HEARTBEAT_MS = 20_000
/** Largest delay a single timer may carry; longer intervals chain timers. */
const MAX_TIMER_MS = 2_147_483_647
/** Settings file name inside the Harness home. */
const SETTINGS_FILE = 'dsh-data-backup.json'

/** Services this plugin needs; without them it stays inactive instead of throwing. */
export const inject = ['connection']

function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

function fail(message, status = 400, extra = {}) {
  return json({ ok: false, error: message, ...extra }, status)
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Apply the Host half.
 * @param ctx - plugin context.
 * @param config - the row's raw config object; settings themselves are stored in the Harness home.
 */
export function apply(ctx, config = {}) {
  const home = resolveHome(typeof config.home === 'string' ? config.home : undefined)
  const settingsPath = join(home, SETTINGS_FILE)
  const log = (message) => {
    try {
      ctx.logger?.info?.(message)
    } catch {
      // Logging must never fail a backup.
    }
  }
  const logError = (message, error) => {
    try {
      ctx.logger?.error?.(message, error)
    } catch {
      // Logging must not replace the reported failure.
    }
  }

  /** Current settings and runtime status. */
  let settings = normalizeConfig(undefined)
  let ready = false
  let timer
  let catchUpTimer
  let busy = false
  const subscribers = new Set()
  const status = {
    lastAuto: null,
    lastRestore: null,
    lastError: null,
    running: false,
    nextRunAt: null,
  }

  const backupDir = () => resolveBackupDir(settings, home)
  const excludedDirs = () => {
    const dir = backupDir()
    return dir.startsWith(home) ? [dir] : []
  }

  function broadcast(frame) {
    const line = `${JSON.stringify(frame)}\n`
    for (const subscriber of subscribers) {
      try {
        subscriber(line)
      } catch {
        // A subscriber that already closed is removed by its own abort hook.
      }
    }
  }

  async function loadSettings() {
    const stored = await readJsonFile(settingsPath)
    settings = normalizeConfig(stored)
  }

  async function saveSettings(next) {
    settings = next
    await mkdir(dirname(settingsPath), { recursive: true })
    const temporary = `${settingsPath}.tmp`
    await writeFile(temporary, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
    await rename(temporary, settingsPath)
  }

  async function statePayload() {
    const dir = backupDir()
    const automatic = await listBackups(dir, AUTO_PREFIX)
    // The newest archive on disk is the last automatic backup even when this
    // process has not run one yet (a restart clears only the in-memory status).
    const stored = automatic[0]
    const lastAuto = status.lastAuto ?? (stored === undefined ? null : {
      at: new Date(stored.mtimeMs).toISOString(),
      path: stored.path,
      bytes: stored.bytes,
      fileCount: null,
      skipped: 0,
      removed: 0,
      trigger: 'earlier-run',
    })
    return {
      ok: true,
      home,
      settingsFile: settingsPath,
      settings,
      defaultDir: join(home, 'backups'),
      effectiveDir: dir,
      defaultFileName: backupFileName(MANUAL_PREFIX),
      maxUploadBytes: MAX_UPLOAD_BYTES,
      automaticBackups: automatic.slice(0, 10).map((backup) => ({
        name: backup.name,
        path: backup.path,
        bytes: backup.bytes,
        mtimeMs: backup.mtimeMs,
      })),
      status: { ...status, lastAuto },
      ready,
    }
  }

  /** One backup run, shared by the manual, automatic, and pre-restore callers. */
  async function runBackup({ dir, name, exclude = excludedDirs(), extraExcludes = [] }) {
    const targetDir = resolve(dir ?? backupDir())
    const fileName = (name ?? backupFileName(MANUAL_PREFIX)).replace(/[\\/:*?"<>|]/g, '_')
    const path = join(targetDir, fileName)
    return createBackup({
      home,
      path,
      excludeDirs: [...exclude, ...extraExcludes],
      log,
    })
  }

  async function autoBackup(trigger) {
    if (!settings.autoEnabled || busy) return
    busy = true
    status.running = true
    const startedAt = new Date().toISOString()
    try {
      const result = await runBackup({ dir: backupDir(), name: backupFileName(AUTO_PREFIX) })
      const removed = await applyRetention(backupDir(), settings.keep)
      status.lastAuto = {
        at: new Date().toISOString(),
        path: result.path,
        bytes: result.bytes,
        fileCount: result.fileCount,
        skipped: result.skipped,
        removed: removed.length,
        trigger,
      }
      status.lastError = null
      log(`dsh-data-backup: automatic backup ${result.path} (${result.bytes} bytes)`)
      broadcast({ type: 'auto-backup', ok: true, at: status.lastAuto.at, name: result.path.split(/[\\/]/).pop(), path: result.path, bytes: result.bytes })
    } catch (error) {
      status.lastError = { at: startedAt, message: messageOf(error), scope: 'auto' }
      logError('dsh-data-backup: automatic backup failed', error)
      broadcast({ type: 'auto-backup', ok: false, at: startedAt, error: messageOf(error) })
    } finally {
      busy = false
      status.running = false
    }
  }

  /** Arm the timer from the current settings; an overdue backup runs once shortly after start. */
  function schedule() {
    if (timer !== undefined) clearTimeout(timer)
    if (catchUpTimer !== undefined) clearTimeout(catchUpTimer)
    timer = undefined
    catchUpTimer = undefined
    status.nextRunAt = null
    if (!settings.autoEnabled) return
    const intervalMs = settings.intervalMinutes * 60_000
    const arm = (delay) => {
      timer = setTimeout(async () => {
        await autoBackup('schedule')
        schedule()
      }, Math.min(delay, MAX_TIMER_MS))
      timer.unref?.()
      status.nextRunAt = new Date(Date.now() + delay).toISOString()
    }
    arm(intervalMs)
    catchUpTimer = setTimeout(() => {
      catchUpTimer = undefined
      void (async () => {
        const [newest] = await listBackups(backupDir(), AUTO_PREFIX)
        const overdue = newest === undefined || Date.now() - newest.mtimeMs >= intervalMs
        if (overdue) await autoBackup('catch-up')
      })().catch((error) => {
        logError('dsh-data-backup: catch-up backup failed', error)
      })
    }, CATCH_UP_DELAY_MS)
    catchUpTimer.unref?.()
  }

  ctx.effect(() => {
    void (async () => {
      await loadSettings()
      ready = true
      schedule()
    })().catch((error) => {
      logError('dsh-data-backup: settings could not be read', error)
    })
    return async () => {
      ready = false
      if (timer !== undefined) clearTimeout(timer)
      if (catchUpTimer !== undefined) clearTimeout(catchUpTimer)
      timer = undefined
      catchUpTimer = undefined
      status.nextRunAt = null
    }
  }, 'dsh-data-backup: settings and schedule')

  /** Route: current settings, status, and recent automatic backups. */
  ctx.effect(() => ctx.connection.fetch.register({
    path: `${ROUTE_BASE}/state`,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async () => json(await statePayload()),
  }), 'dsh-data-backup: state route')

  /** Route: update settings (a partial object) and re-arm the schedule. */
  ctx.effect(() => ctx.connection.fetch.register({
    path: `${ROUTE_BASE}/config`,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      let patch
      try {
        patch = await request.json()
      } catch {
        return fail('the request body is not JSON')
      }
      let next
      try {
        next = validateConfigPatch(patch)
      } catch (error) {
        return fail(messageOf(error), 400, { code: error.code })
      }
      const merged = normalizeConfig({ ...settings, ...next })
      try {
        await saveSettings(merged)
      } catch (error) {
        return fail(`could not save the settings: ${messageOf(error)}`, 500)
      }
      schedule()
      return json(await statePayload())
    },
  }), 'dsh-data-backup: config route')

  /** Route: run one backup now into a chosen directory and file name. */
  ctx.effect(() => ctx.connection.fetch.register({
    path: `${ROUTE_BASE}/run`,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      let body
      try {
        body = serverTarget(await request.json())
      } catch (error) {
        return fail(messageOf(error))
      }
      if (busy) return fail('another backup is running', 409)
      busy = true
      status.running = true
      try {
        const result = await runBackup(body)
        return json({
          ok: true,
          path: result.path,
          bytes: result.bytes,
          fileCount: result.fileCount,
          skipped: result.skipped,
          durationMs: result.durationMs,
        })
      } catch (error) {
        logError('dsh-data-backup: manual backup failed', error)
        return fail(`the backup failed: ${messageOf(error)}`, 500)
      } finally {
        busy = false
        status.running = false
      }
    },
  }), 'dsh-data-backup: run route')

  /** Route: restore one uploaded archive, archiving the live data first. */
  ctx.effect(() => ctx.connection.fetch.register({
    path: `${ROUTE_BASE}/restore`,
    methods: ['POST'],
    requestBody: 'streaming',
    fetch: async (request) => {
      if (busy) {
        await request.body?.cancel()
        return fail('another backup or restore is running', 409)
      }
      busy = true
      status.running = true
      let upload
      try {
        upload = await bufferUpload(request, MAX_UPLOAD_BYTES)
        if (upload === undefined) {
          return fail(`the archive exceeds ${MAX_UPLOAD_BYTES} bytes`, 413)
        }
        let reader
        try {
          reader = await ZipReader.open(upload.path)
        } catch (error) {
          return fail(`the file is not a readable zip archive: ${messageOf(error)}`)
        }
        try {
          const manifest = await readManifest(reader)
          const preRestore = join(backupDir(), `${PRE_RESTORE_PREFIX}${timestamp()}.zip`)
          let preRestoreResult
          try {
            preRestoreResult = await createBackup({
              home,
              path: preRestore,
              excludeDirs: excludedDirs(),
              log,
            })
          } catch (error) {
            return fail(`could not archive the current data before restoring: ${messageOf(error)}`, 500)
          }
          let outcome
          try {
            outcome = await extractBackup({ reader, home, excludeDirs: excludedDirs(), log })
          } catch (error) {
            return fail(`restore failed: ${messageOf(error)}; the pre-restore backup is ${preRestore}`, 500, {
              preRestorePath: preRestore,
            })
          }
          await reader.close()
          reader = undefined
          await loadSettings()
          schedule()
          status.lastRestore = {
            at: new Date().toISOString(),
            restored: outcome.restored,
            failed: outcome.failed.length,
            preRestorePath: preRestore,
            takenAt: manifest.createdAt,
          }
          log(`dsh-data-backup: restored ${outcome.restored} files from a backup taken ${manifest.createdAt}`)
          return json({
            ok: true,
            restored: outcome.restored,
            failed: outcome.failed.slice(0, 50),
            preRestorePath: preRestore,
            preRestoreBytes: preRestoreResult.bytes,
            takenAt: manifest.createdAt,
            restartRecommended: true,
          })
        } finally {
          await reader?.close()
        }
      } catch (error) {
        logError('dsh-data-backup: restore failed', error)
        return fail(`restore failed: ${messageOf(error)}`, 500)
      } finally {
        await discardUpload(upload?.path)
        busy = false
        status.running = false
      }
    },
  }), 'dsh-data-backup: restore route')

  /** Route: one long-lived NDJSON stream of backup events for the open page. */
  ctx.effect(() => ctx.connection.fetch.register({
    path: `${ROUTE_BASE}/events`,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: async (request) => {
      const encoder = new TextEncoder()
      let heartbeat
      let closed = false
      const stream = new ReadableStream({
        start(controller) {
          const send = (line) => {
            if (closed) return
            try {
              controller.enqueue(encoder.encode(line))
            } catch {
              closed = true
            }
          }
          subscribers.add(send)
          send(`${JSON.stringify({ type: 'state', ok: true, status })}\n`)
          heartbeat = setInterval(() => { send('\n') }, HEARTBEAT_MS)
          heartbeat.unref?.()
          request.signal.addEventListener('abort', () => {
            closed = true
            subscribers.delete(send)
            if (heartbeat !== undefined) clearInterval(heartbeat)
            try {
              controller.close()
            } catch {
              // The stream already ended.
            }
          }, { once: true })
        },
        cancel() {
          closed = true
          if (heartbeat !== undefined) clearInterval(heartbeat)
        },
      })
      return new Response(stream, {
        status: 200,
        headers: {
          'content-type': 'application/x-ndjson; charset=utf-8',
          'cache-control': 'no-store, no-transform',
          'x-content-type-options': 'nosniff',
        },
      })
    },
  }), 'dsh-data-backup: event stream')
}

/** Validate the manual backup target from the browser: an optional directory and file name. */
function serverTarget(body) {
  const dir = typeof body?.dir === 'string' ? body.dir.trim() : ''
  if (dir !== '' && !isAbsolute(dir)) throw new Error('the save location must be an absolute path')
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  if (name !== '') {
    if (name.includes('/') || name.includes('\\') || name.includes('..') || /^[A-Za-z]:/.test(name)) {
      throw new Error('the file name must not contain a path')
    }
  }
  return { dir: dir === '' ? undefined : resolve(dir), name: name === '' ? undefined : name.endsWith('.zip') ? name : `${name}.zip` }
}