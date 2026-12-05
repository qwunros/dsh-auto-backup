/**
 * Minimal ZIP archive support built on node:zlib, so the bundle needs no
 * dependencies. `ZipWriter` streams entries into a file through a data
 * descriptor (sizes and CRC follow the data); `ZipReader` reads the central
 * directory of an archive and inflates one entry at a time. Archives larger
 * than 4 GiB are out of scope and rejected instead of producing ZIP64.
 *
 * @module ./zip.js
 */

import { open } from 'node:fs/promises'
import zlib from 'node:zlib'

const LOCAL_SIGNATURE = 0x04034b50
const CENTRAL_SIGNATURE = 0x02014b50
const EOCD_SIGNATURE = 0x06054b50
const DESCRIPTOR_SIGNATURE = 0x08074b50
/** General-purpose flags: UTF-8 names plus a trailing data descriptor. */
const FLAGS = 0x0800 | 0x0008
const METHOD_STORE = 0
const METHOD_DEFLATE = 8
const MAX_UINT32 = 0xffffffff
/** Files at or below this size are deflated in memory; larger ones are stored. */
export const DEFLATE_LIMIT = 64 * 1024 * 1024
const CHUNK = 1024 * 1024

const CRC_TABLE = new Int32Array(256)
for (let n = 0; n < 256; n += 1) {
  let crc = n
  for (let k = 0; k < 8; k += 1) crc = (crc & 1) !== 0 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1
  CRC_TABLE[n] = crc
}

/** Incremental CRC-32 (IEEE) over byte chunks; start from 0 and finish with `value()`. */
export class Crc32 {
  #crc = 0xffffffff

  update(buffer) {
    let crc = this.#crc
    for (let index = 0; index < buffer.length; index += 1) {
      crc = CRC_TABLE[(crc ^ buffer[index]) & 0xff] ^ (crc >>> 8)
    }
    this.#crc = crc
    return this
  }

  value() {
    return (this.#crc ^ 0xffffffff) >>> 0
  }
}

function dosDateTime(date) {
  const time = new Date(date.getTime())
  const year = Math.min(Math.max(time.getFullYear(), 1980), 2107)
  time.setFullYear(year)
  return {
    time: (time.getHours() << 11) | (time.getMinutes() << 5) | (time.getSeconds() >>> 1),
    date: ((year - 1980) << 9) | ((time.getMonth() + 1) << 5) | time.getDate(),
  }
}

function utf8(text) {
  return Buffer.from(text, 'utf8')
}

/** Write a whole buffer at the current position of a file handle. */
async function writeAll(handle, buffer) {
  let written = 0
  while (written < buffer.length) {
    const { bytesWritten } = await handle.write(buffer, written, buffer.length - written)
    if (bytesWritten <= 0) throw new Error('zip write made no progress')
    written += bytesWritten
  }
}

export class ZipWriter {
  #handle
  #offset = 0
  #central = []
  #closed = false

  /** Create (or truncate) the archive at `path`. Prefer {@link ZipWriter.create}. */
  constructor(handle) {
    this.#handle = handle
  }

  static async create(path) {
    return new ZipWriter(await open(path, 'w'))
  }

  get closed() {
    return this.#closed
  }

  /** Bytes written so far. */
  get offset() {
    return this.#offset
  }

  async #localHeader(name, method, date) {
    const encoded = utf8(name)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(LOCAL_SIGNATURE, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(FLAGS, 6)
    header.writeUInt16LE(method, 8)
    header.writeUInt16LE(date.time, 10)
    header.writeUInt16LE(date.date, 12)
    header.writeUInt32LE(0, 14)
    header.writeUInt32LE(0, 18)
    header.writeUInt32LE(0, 22)
    header.writeUInt16LE(encoded.length, 26)
    header.writeUInt16LE(0, 28)
    await writeAll(this.#handle, header)
    await writeAll(this.#handle, encoded)
    this.#offset += 30 + encoded.length
  }

  async #descriptor(crc, compressed, uncompressed) {
    const descriptor = Buffer.alloc(16)
    descriptor.writeUInt32LE(DESCRIPTOR_SIGNATURE, 0)
    descriptor.writeUInt32LE(crc, 4)
    descriptor.writeUInt32LE(compressed, 8)
    descriptor.writeUInt32LE(uncompressed, 12)
    await writeAll(this.#handle, descriptor)
    this.#offset += 16
  }

  async #centralEntry(name, method, date, crc, compressed, uncompressed, localOffset, directory) {
    const encoded = utf8(name)
    const record = Buffer.alloc(46)
    record.writeUInt32LE(CENTRAL_SIGNATURE, 0)
    record.writeUInt16LE(20, 4)
    record.writeUInt16LE(20, 6)
    record.writeUInt16LE(FLAGS, 8)
    record.writeUInt16LE(method, 10)
    record.writeUInt16LE(date.time, 12)
    record.writeUInt16LE(date.date, 14)
    record.writeUInt32LE(crc, 16)
    record.writeUInt32LE(compressed, 20)
    record.writeUInt32LE(uncompressed, 24)
    record.writeUInt16LE(encoded.length, 28)
    record.writeUInt16LE(0, 30)
    record.writeUInt16LE(0, 32)
    record.writeUInt16LE(0, 34)
    record.writeUInt16LE(0, 36)
    record.writeUInt32LE(directory ? 0x10 : 0, 38)
    record.writeUInt32LE(localOffset, 42)
    this.#central.push(record, encoded)
  }

  #checkOffset(extra) {
    if (this.#offset + extra > MAX_UINT32) throw new Error('zip64-required: the archive exceeds 4 GiB')
  }

  /** Add an in-memory file. */
  async addBuffer(name, buffer, modifiedAt = new Date()) {
    if (name.endsWith('/')) throw new Error(`file name must not end with a slash: ${name}`)
    this.#checkOffset(buffer.length + 46 + 32)
    const date = dosDateTime(modifiedAt)
    const localOffset = this.#offset
    const method = buffer.length <= DEFLATE_LIMIT ? METHOD_DEFLATE : METHOD_STORE
    const payload = method === METHOD_DEFLATE ? zlib.deflateRawSync(buffer, { level: 6 }) : buffer
    const crc = new Crc32().update(buffer).value()
    await this.#localHeader(name, method, date)
    await writeAll(this.#handle, payload)
    this.#offset += payload.length
    await this.#descriptor(crc, payload.length, buffer.length)
    await this.#centralEntry(name, method, date, crc, payload.length, buffer.length, localOffset, false)
  }

  /** Add one file from disk. Files up to {@link DEFLATE_LIMIT} are read into memory and deflated; larger ones are stored in chunks. */
  async addFile(name, path, modifiedAt = new Date(), estimatedSize = 0) {
    this.#checkOffset(46 + 32 + CHUNK)
    const date = dosDateTime(modifiedAt)
    const localOffset = this.#offset
    const method = estimatedSize > DEFLATE_LIMIT ? METHOD_STORE : METHOD_DEFLATE
    const source = await open(path, 'r')
    try {
      await this.#localHeader(name, method, date)
      const crc = new Crc32()
      let compressed = 0
      let total = 0
      const emit = async (data, finish) => {
        crc.update(data)
        const payload = method === METHOD_STORE
          ? data
          : zlib.deflateRawSync(data, finish ? { level: 6 } : { level: 6, finishFlush: zlib.constants.Z_SYNC_FLUSH })
        await writeAll(this.#handle, payload)
        compressed += payload.length
        this.#offset += payload.length
        total += data.length
        this.#checkOffset(0)
      }
      if (method === METHOD_DEFLATE) {
        await emit(await source.readFile(), true)
      } else {
        const chunk = Buffer.allocUnsafe(CHUNK)
        for (;;) {
          const { bytesRead } = await source.read(chunk, 0, CHUNK, null)
          if (bytesRead <= 0) break
          await emit(chunk.subarray(0, bytesRead), false)
        }
      }
      await this.#descriptor(crc.value(), compressed, total)
      await this.#centralEntry(name, method, date, crc.value(), compressed, total, localOffset, false)
    } finally {
      await source.close()
    }
  }

  /** Add an empty directory entry (`name` ends with a slash). */
  async addDirectory(name, modifiedAt = new Date()) {
    if (!name.endsWith('/')) throw new Error(`directory name must end with a slash: ${name}`)
    this.#checkOffset(46 + 32)
    const date = dosDateTime(modifiedAt)
    const localOffset = this.#offset
    await this.#localHeader(name, METHOD_STORE, date)
    await this.#descriptor(0, 0, 0)
    await this.#centralEntry(name, METHOD_STORE, date, 0, 0, 0, localOffset, true)
  }

  /** Write the central directory and the end record, then close the file. */
  async close() {
    if (this.#closed) return
    this.#closed = true
    try {
      const centralOffset = this.#offset
      let centralSize = 0
      for (const part of this.#central) {
        await writeAll(this.#handle, part)
        centralSize += part.length
      }
      if (this.#central.length / 2 > 0xffff || centralOffset + centralSize > MAX_UINT32) {
        throw new Error('zip64-required: the archive exceeds 4 GiB or 65535 entries')
      }
      const eocd = Buffer.alloc(22)
      eocd.writeUInt32LE(EOCD_SIGNATURE, 0)
      eocd.writeUInt16LE(0, 4)
      eocd.writeUInt16LE(0, 6)
      eocd.writeUInt16LE(this.#central.length / 2, 8)
      eocd.writeUInt16LE(this.#central.length / 2, 10)
      eocd.writeUInt32LE(centralSize, 12)
      eocd.writeUInt32LE(centralOffset, 16)
      eocd.writeUInt16LE(0, 20)
      await writeAll(this.#handle, eocd)
    } finally {
      await this.#handle.close()
    }
  }

  /** Close without finishing the archive; for failures, pair with unlinking the partial file. */
  async abandon() {
    this.#closed = true
    await this.#handle.close()
  }
}

/** One central-directory record. */
export class ZipEntry {
  constructor(name, method, compressedSize, uncompressedSize, crc32, localOffset) {
    /** Normalized archive path with forward slashes; directories end with a slash. */
    this.name = name
    this.method = method
    this.compressedSize = compressedSize
    this.uncompressedSize = uncompressedSize
    this.crc32 = crc32
    this.localOffset = localOffset
  }

  get isDirectory() {
    return this.name.endsWith('/')
  }
}

export class ZipReader {
  #handle
  #size
  #closed = false

  constructor(handle, size, entries) {
    this.#handle = handle
    this.#size = size
    this.entries = entries
  }

  /** Open the archive at `path` and read its central directory. */
  static async open(path) {
    const handle = await open(path, 'r')
    try {
      const { size } = await handle.stat()
      if (size < 22) throw new Error('not a zip archive: the file is too short')
      const tailLength = Math.min(size, 66000)
      const tail = Buffer.alloc(tailLength)
      await handle.read(tail, 0, tailLength, size - tailLength)
      const eocdOffset = findEocd(tail)
      if (eocdOffset < 0) throw new Error('not a zip archive: end record not found')
      const total = tail.readUInt16LE(eocdOffset + 10)
      const centralSize = tail.readUInt32LE(eocdOffset + 12)
      const centralOffset = tail.readUInt32LE(eocdOffset + 16)
      if (centralOffset + centralSize > size) throw new Error('not a zip archive: central directory lies outside the file')
      const central = Buffer.alloc(centralSize)
      await handle.read(central, 0, centralSize, centralOffset)
      const entries = []
      let position = 0
      while (position + 46 <= central.length) {
        if (central.readUInt32LE(position) !== CENTRAL_SIGNATURE) throw new Error('not a zip archive: central record signature mismatch')
        const method = central.readUInt16LE(position + 10)
        const crc = central.readUInt32LE(position + 16)
        const compressedSize = central.readUInt32LE(position + 20)
        const uncompressedSize = central.readUInt32LE(position + 24)
        const nameLength = central.readUInt16LE(position + 28)
        const extraLength = central.readUInt16LE(position + 30)
        const commentLength = central.readUInt16LE(position + 32)
        const localOffset = central.readUInt32LE(position + 42)
        if (compressedSize === MAX_UINT32 || uncompressedSize === MAX_UINT32 || localOffset === MAX_UINT32) {
          throw new Error('zip64 archives are not supported')
        }
        const rawName = central.subarray(position + 46, position + 46 + nameLength).toString('utf8')
        entries.push(new ZipEntry(rawName.replaceAll('\\', '/'), method, compressedSize, uncompressedSize, crc, localOffset))
        position += 46 + nameLength + extraLength + commentLength
      }
      if (entries.length !== total) throw new Error('not a zip archive: central directory is inconsistent')
      return new ZipReader(handle, size, entries)
    } catch (error) {
      await handle.close()
      throw error
    }
  }

  get closed() {
    return this.#closed
  }

  /** Inflate one entry into memory and verify its CRC. */
  async readEntry(entry) {
    if (this.#closed) throw new Error('zip reader is closed')
    if (entry.isDirectory) return Buffer.alloc(0)
    const header = Buffer.alloc(30)
    await this.#handle.read(header, 0, 30, entry.localOffset)
    if (header.readUInt32LE(0) !== LOCAL_SIGNATURE) throw new Error(`corrupt entry ${entry.name}: local header signature mismatch`)
    const dataOffset = entry.localOffset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28)
    if (dataOffset + entry.compressedSize > this.#size) throw new Error(`corrupt entry ${entry.name}: data lies outside the file`)
    const compressed = Buffer.alloc(entry.compressedSize)
    if (entry.compressedSize > 0) await this.#handle.read(compressed, 0, entry.compressedSize, dataOffset)
    let data
    if (entry.method === METHOD_DEFLATE) data = zlib.inflateRawSync(compressed)
    else if (entry.method === METHOD_STORE) data = compressed
    else throw new Error(`unsupported compression method ${entry.method} for ${entry.name}`)
    if (data.length !== entry.uncompressedSize) throw new Error(`corrupt entry ${entry.name}: size mismatch`)
    if (new Crc32().update(data).value() !== entry.crc32) throw new Error(`corrupt entry ${entry.name}: checksum mismatch`)
    return data
  }

  async close() {
    if (this.#closed) return
    this.#closed = true
    await this.#handle.close()
  }
}

/** Find the end-of-central-directory record in the file tail; -1 when absent. */
function findEocd(tail) {
  for (let position = tail.length - 22; position >= 0; position -= 1) {
    if (tail.readUInt32LE(position) !== EOCD_SIGNATURE) continue
    const commentLength = tail.readUInt16LE(position + 20)
    if (position + 22 + commentLength === tail.length) return position
  }
  return -1
}
