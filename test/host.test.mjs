import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'

const root = await mkdtemp(join(tmpdir(), 'dsh-backup-host-'))
const home = join(root, 'home')
const target = join(root, 'save-here')

await mkdir(join(home, 'sessions', 's1'), { recursive: true })
await writeFile(join(home, 'sessions', 's1', 'log.jsonl'), 'first\n')
await writeFile(join(home, 'settings.json'), JSON.stringify({ theme: 'dark' }))

/** Register routes the way the Connection service would, and collect disposers. */
function createContext() {
  const routes = new Map()
  const disposers = []
  const ctx = {
    logger: { info() {}, error() {} },
    effect(callback) {
      const disposer = callback()
      if (typeof disposer === 'function') disposers.push(disposer)
      return disposer
    },
    connection: {
      fetch: {
        async register(route) {
          routes.set(`${route.methods.join(',')} ${route.path}`, route)
          return async () => { routes.delete(`${route.methods.join(',')} ${route.path}`) }
        },
      },
    },
  }
  return { ctx, routes, disposers }
}

/** Send one Fetch request to the registered route. */
async function call(routes, method, path, body, headers = {}) {
  const route = routes.get(`${method} /api/dsh-data-backup/${path}`)
  assert.ok(route !== undefined, `route ${method} ${path} is not registered`)
  const init = { method, headers: { 'content-type': 'application/json', ...headers } }
  if (body !== undefined) init.body = body
  const response = await route.fetch(new Request(`http://localhost/api/dsh-data-backup/${path}`, init))
  const text = await response.text()
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = text
  }
  return { status: response.status, body: parsed }
}

const { ctx, routes, disposers } = createContext()
apply(ctx, { home })
// Let the activation effect read the settings file.
await new Promise((resolve) => { setTimeout(resolve, 30) })

// --- state ---------------------------------------------------------------
{
  const { status, body } = await call(routes, 'POST', 'state')
  assert.equal(status, 200)
  assert.equal(body.ok, true)
  assert.equal(body.home, home)
  assert.equal(body.defaultDir, join(home, 'backups'))
  assert.match(body.defaultFileName, /^dsh-backup-\d{8}-\d{6}\.zip$/)
  assert.deepEqual(body.settings, { autoEnabled: false, intervalMinutes: 60, keep: 10, dir: '' })
  console.log('route state: ok')
}

// --- configuration -------------------------------------------------------
{
  const bad = await call(routes, 'POST', 'config', JSON.stringify({ intervalMinutes: 0 }))
  assert.equal(bad.body.ok, false)
  assert.match(bad.body.error, /intervalMinutes/)
  const notJson = await call(routes, 'POST', 'config', 'not json')
  assert.equal(notJson.status, 400)

  const good = await call(routes, 'POST', 'config', JSON.stringify({ intervalMinutes: 15, keep: 3, dir: target }))
  assert.equal(good.body.ok, true)
  assert.equal(good.body.settings.intervalMinutes, 15)
  assert.equal(good.body.settings.keep, 3)
  assert.equal(good.body.effectiveDir, target)
  const stored = JSON.parse(await readFile(join(home, 'dsh-data-backup.json'), 'utf8'))
  assert.deepEqual(stored, { autoEnabled: false, intervalMinutes: 15, keep: 3, dir: target })
  console.log('route config: ok')
}

// --- manual backup -------------------------------------------------------
let backupPath
{
  const relative = await call(routes, 'POST', 'run', JSON.stringify({ dir: 'relative/path' }))
  assert.equal(relative.body.ok, false)
  const named = await call(routes, 'POST', 'run', JSON.stringify({ name: '../escape' }))
  assert.equal(named.body.ok, false)

  const { body } = await call(routes, 'POST', 'run', JSON.stringify({ dir: target, name: 'manual.zip' }))
  assert.equal(body.ok, true, body.error)
  assert.equal(body.path, join(target, 'manual.zip'))
  const info = await stat(body.path)
  assert.ok(info.size > 0)
  assert.equal(body.fileCount, 3)
  backupPath = body.path
  console.log('route run: ok', info.size, 'bytes')
}

// --- restore -------------------------------------------------------------
{
  await writeFile(join(home, 'settings.json'), JSON.stringify({ theme: 'light' }))
  await writeFile(join(home, 'sessions', 's1', 'log.jsonl'), 'changed\n')
  const bytes = await readFile(backupPath)
  const response = await call(routes, 'POST', 'restore', bytes, {
    'content-type': 'application/octet-stream',
    'content-length': String(bytes.length),
  })
  assert.equal(response.status, 200, JSON.stringify(response.body))
  assert.equal(response.body.ok, true, response.body.error)
  assert.ok(response.body.restored > 0)
  assert.equal(await readFile(join(home, 'settings.json'), 'utf8'), JSON.stringify({ theme: 'dark' }))
  assert.equal(await readFile(join(home, 'sessions', 's1', 'log.jsonl'), 'utf8'), 'first\n')
  const preRestore = await stat(response.body.preRestorePath)
  assert.ok(preRestore.size > 0)
  assert.equal(response.body.restartRecommended, true)
  console.log('route restore: ok', response.body.restored, 'entries')
}

// --- restore rejects non-archives ---------------------------------------
{
  const response = await call(routes, 'POST', 'restore', Buffer.from('not a zip'), {
    'content-type': 'application/octet-stream',
  })
  assert.equal(response.body.ok, false)
  assert.match(response.body.error, /zip|readable/)
  console.log('route restore rejects junk: ok')
}

// --- event stream --------------------------------------------------------
{
  const route = routes.get('GET /api/dsh-data-backup/events')
  assert.ok(route !== undefined)
  const controller = new AbortController()
  const response = await route.fetch(new Request('http://localhost/api/dsh-data-backup/events', {
    method: 'GET',
    signal: controller.signal,
  }))
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /ndjson/)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  const { value } = await reader.read()
  const frame = JSON.parse(decoder.decode(value).split('\n')[0])
  assert.equal(frame.type, 'state')
  controller.abort()
  await reader.cancel().catch(() => undefined)
  console.log('route events: ok', frame.type)
}

// --- teardown ------------------------------------------------------------
for (const disposer of disposers) await disposer()
await rm(root, { recursive: true, force: true })
console.log('HOST TESTS PASSED')