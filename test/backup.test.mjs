import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  applyRetention, backupFileName, collectEntries, createBackup, extractBackup, normalizeConfig, readManifest,
  resolveBackupDir, resolveHome, safeEntryName, timestamp, validateConfigPatch,
} from '../lib/backup.js'
import { ZipReader, ZipWriter } from '../lib/zip.js'

const root = await mkdtemp(join(tmpdir(), 'dsh-backup-test-'))
const home = join(root, 'home')
const backupDir = join(home, 'backups')

async function seed() {
  await mkdir(join(home, 'sessions', 'a'), { recursive: true })
  await mkdir(join(home, 'profiles', 'web', 'node_modules', 'pkg'), { recursive: true })
  await mkdir(join(home, 'dsh-runtimes', 'python'), { recursive: true })
  await mkdir(backupDir, { recursive: true })
  await writeFile(join(home, 'sessions', 'a', 'log.jsonl'), 'line1\nline2\n')
  await writeFile(join(home, 'sessions', 'a', 'empty.txt'), '')
  await writeFile(join(home, 'settings.json'), JSON.stringify({ a: 1 }))
  await writeFile(join(home, 'profiles', 'web', 'cordis.patch.yml'), '[]\n')
  await writeFile(join(home, 'profiles', 'web', 'node_modules', 'pkg', 'index.js'), 'module\n')
  await writeFile(join(home, 'dsh-runtimes', 'python', 'big.bin'), 'x'.repeat(1024))
  await writeFile(join(backupDir, 'old.zip'), 'not a backup')
}

await seed()

// --- zip round trip -------------------------------------------------------
{
  const path = join(root, 'roundtrip.zip')
  const writer = await ZipWriter.create(path)
  await writer.addDirectory('dir/')
  await writer.addBuffer('dir/a.txt', Buffer.from('hello 世界'))
  await writer.addBuffer('big.txt', Buffer.alloc(200000, 7))
  await writer.close()
  const reader = await ZipReader.open(path)
  const names = reader.entries.map((entry) => entry.name)
  assert.deepEqual(names, ['dir/', 'dir/a.txt', 'big.txt'])
  assert.equal((await reader.readEntry(reader.entries[1])).toString('utf8'), 'hello 世界')
  assert.equal((await reader.readEntry(reader.entries[2])).length, 200000)
  await reader.close()
  console.log('zip round trip: ok')
}

// --- excluded paths -------------------------------------------------------
{
  const { files, directories } = await collectEntries(home)
  const names = files.map((file) => file.relative).sort()
  assert.deepEqual(names, ['profiles/web/cordis.patch.yml', 'sessions/a/empty.txt', 'sessions/a/log.jsonl', 'settings.json'])
  assert.ok(!names.some((name) => name.includes('node_modules')))
  assert.ok(!names.some((name) => name.startsWith('dsh-runtimes/')))
  assert.ok(!names.some((name) => name.startsWith('backups/')))
  assert.ok(directories.includes('sessions/a'))
  console.log('excluded paths: ok', names.length, 'files,', directories.length, 'directories')
}

// --- backup and restore ---------------------------------------------------
let archive
{
  const path = join(root, 'backup.zip')
  const result = await createBackup({ home, path, excludeDirs: [backupDir] })
  archive = path
  assert.ok(result.bytes > 0)
  assert.equal(result.skipped, 0)
  const reader = await ZipReader.open(path)
  const manifest = await readManifest(reader)
  assert.equal(manifest.format, 'dsh-backup')
  assert.equal(manifest.version, 1)
  const names = reader.entries.map((entry) => entry.name)
  assert.ok(names.includes('dsh-backup.json'))
  assert.ok(names.includes('sessions/a/log.jsonl'))
  assert.ok(names.includes('sessions/'))
  assert.ok(!names.some((name) => name.startsWith('dsh-runtimes')))
  await reader.close()
  console.log('backup: ok', result.bytes, 'bytes,', result.fileCount, 'files')
}

// --- restore replaces live data ------------------------------------------
{
  await writeFile(join(home, 'settings.json'), JSON.stringify({ a: 2 }))
  await writeFile(join(home, 'added-after-backup.txt'), 'outside the covered directories')
  await rm(join(home, 'sessions', 'a', 'log.jsonl'))
  await mkdir(join(home, 'sessions', 'stale-session'), { recursive: true })
  await writeFile(join(home, 'sessions', 'stale-session', 'log.jsonl'), 'stale')
  await writeFile(join(home, 'sessions', 'a', 'extra-after-backup.txt'), 'stale')
  await rm(join(home, 'profiles', 'web', 'cordis.patch.yml'))
  // An installed package the archive never holds must survive a restore.
  const reader = await ZipReader.open(archive)
  const outcome = await extractBackup({ reader, home })
  await reader.close()
  assert.equal(outcome.failed.length, 0, JSON.stringify(outcome.failed))
  assert.equal(await readFile(join(home, 'settings.json'), 'utf8'), JSON.stringify({ a: 1 }))
  assert.equal(await readFile(join(home, 'sessions', 'a', 'log.jsonl'), 'utf8'), 'line1\nline2\n')
  assert.equal(await readFile(join(home, 'profiles', 'web', 'cordis.patch.yml'), 'utf8'), '[]\n')
  // Data the backup no longer holds is pruned inside the directories it covers.
  await assert.rejects(stat(join(home, 'sessions', 'stale-session')))
  await assert.rejects(stat(join(home, 'sessions', 'a', 'extra-after-backup.txt')))
  // Installed plugin packages and top-level files outside the archive stay.
  assert.equal(await readFile(join(home, 'profiles', 'web', 'node_modules', 'pkg', 'index.js'), 'utf8'), 'module\n')
  assert.equal(await readFile(join(home, 'added-after-backup.txt'), 'utf8'), 'outside the covered directories')
  console.log('restore: ok', outcome.restored, 'entries written')
}

// --- unsafe paths rejected ------------------------------------------------
{
  for (const bad of ['../escape.txt', '/abs.txt', 'a/../../b.txt', 'C:/x.txt', 'a\\b.txt', '', './x', 'a//b']) {
    assert.equal(safeEntryName(bad), null, `expected null for ${JSON.stringify(bad)}`)
  }
  assert.equal(safeEntryName('a/b.txt'), 'a/b.txt')
  assert.equal(safeEntryName('dir/'), 'dir/')
  console.log('safe paths: ok')
}

// --- retention and naming -------------------------------------------------
{
  for (let index = 0; index < 4; index += 1) {
    const name = `dsh-auto-backup-2026010${index + 1}-000000.zip`
    await writeFile(join(backupDir, name), 'zip')
    // Distinct mtimes, so the newest-first order is deterministic.
    const time = new Date(2026, 0, index + 1)
    await (await import('node:fs/promises')).utimes(join(backupDir, name), time, time)
  }
  const removed = await applyRetention(backupDir, 2)
  assert.equal(removed.length, 2)
  const left = (await readdir(backupDir)).filter((name) => name.startsWith('dsh-auto-backup-')).sort()
  assert.deepEqual(left, ['dsh-auto-backup-20260103-000000.zip', 'dsh-auto-backup-20260104-000000.zip'])
  assert.match(backupFileName('dsh-backup-', new Date(2026, 11, 5, 18, 30, 9)), /^dsh-backup-20261205-183009\.zip$/)
  assert.equal(timestamp(new Date(2026, 0, 2, 3, 4, 5)), '20260102-030405')
  console.log('retention: ok')
}

// --- configuration --------------------------------------------------------
{
  assert.deepEqual(normalizeConfig(undefined), { autoEnabled: false, intervalMinutes: 60, keep: 10, dir: '' })
  assert.deepEqual(normalizeConfig({ autoEnabled: true, intervalMinutes: 15, keep: 3, dir: ' D:\\b ' }), {
    autoEnabled: true, intervalMinutes: 15, keep: 3, dir: 'D:\\b',
  })
  assert.deepEqual(validateConfigPatch({ intervalMinutes: 5 }), { intervalMinutes: 5 })
  assert.throws(() => validateConfigPatch({ intervalMinutes: 0 }), /intervalMinutes/)
  assert.throws(() => validateConfigPatch({ keep: 0 }), /keep/)
  assert.throws(() => validateConfigPatch({ autoEnabled: 'yes' }), /autoEnabled/)
  assert.equal(resolveBackupDir({ dir: '' }, home), join(home, 'backups'))
  assert.equal(resolveBackupDir({ dir: join(root, 'elsewhere') }, home), join(root, 'elsewhere'))
  assert.equal(resolveHome(undefined, { DSH_HOME: home }), home)
  assert.equal(resolveHome(`~\\dsh-test`, {}), join((await import('node:os')).homedir(), 'dsh-test'))
  console.log('configuration: ok')
}

await rm(root, { recursive: true, force: true })
console.log('ALL TESTS PASSED')