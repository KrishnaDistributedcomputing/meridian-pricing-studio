import { inflateRawSync } from "node:zlib";

import { readWorkbookXml, type WorkbookSheet } from "./ooxml-core";
export type { WorkbookSheet } from "./ooxml-core";

/** Hard limits for reading an uploaded workbook. A real Azure export is far below all of them. */
export const XLSX_LIMITS = {
  maxEntries: 2000,
  maxEntryBytes: 16 * 1024 * 1024,
  maxTotalBytes: 48 * 1024 * 1024,
} as const;

export class WorkbookLimitError extends Error {
  constructor(message = "The workbook is too large to read once unpacked.") {
    super(message);
    this.name = "WorkbookLimitError";
  }
}

type ZipEntry = {
  method: number;
  flags: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
};

type ZipReader = (name: string) => Buffer | null;

export function readXlsxSheets(bytes: Uint8Array): WorkbookSheet[] {
  const byName = openZip(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  return readWorkbookXml(name => text(byName, name));
}

function openZip(buffer: Buffer, limits: typeof XLSX_LIMITS = XLSX_LIMITS): ZipReader {
  const need = (offset: number, length: number) => {
    if (!Number.isInteger(offset) || offset < 0 || length < 0 || offset + length > buffer.length) throw new Error("zip");
  };
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error("zip");
  need(eocd, 22);
  const count = buffer.readUInt16LE(eocd + 10);
  let cursor = buffer.readUInt32LE(eocd + 16);
  if (count === 0xffff || cursor === 0xffffffff) throw new Error("zip64");
  if (count > limits.maxEntries) throw new WorkbookLimitError("The workbook holds too many parts to read.");
  const entries = new Map<string, ZipEntry>();
  for (let index = 0; index < count; index += 1) {
    need(cursor, 46);
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error("zip");
    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    need(cursor + 46, nameLength);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8").replace(/\\/g, "/");
    if (!entries.has(name)) entries.set(name, { method, flags, compressedSize, uncompressedSize, localOffset });
    cursor += 46 + nameLength + extraLength + commentLength;
  }

  const cache = new Map<string, Buffer | null>();
  let total = 0;
  return (name: string) => {
    if (cache.has(name)) return cache.get(name) ?? null;
    const entry = entries.get(name);
    if (!entry) return null;
    if (entry.flags & 0x1) throw new Error("encrypted workbook part");
    if (entry.uncompressedSize > limits.maxEntryBytes || entry.compressedSize > limits.maxEntryBytes) throw new WorkbookLimitError();
    need(entry.localOffset, 30);
    if (buffer.readUInt32LE(entry.localOffset) !== 0x04034b50) throw new Error("zip");
    const start = entry.localOffset + 30 + buffer.readUInt16LE(entry.localOffset + 26) + buffer.readUInt16LE(entry.localOffset + 28);
    need(start, entry.compressedSize);
    const compressed = buffer.subarray(start, start + entry.compressedSize);
    const budget = Math.min(limits.maxEntryBytes, limits.maxTotalBytes - total);
    if (budget <= 0) throw new WorkbookLimitError();
    let data: Buffer | null;
    if (entry.method === 0) {
      if (compressed.length > budget) throw new WorkbookLimitError();
      data = Buffer.from(compressed);
    } else if (entry.method === 8) {
      try {
        data = inflateRawSync(compressed, { maxOutputLength: budget });
      } catch (error) {
        if ((error as { code?: string }).code === "ERR_BUFFER_TOO_LARGE" || error instanceof RangeError) throw new WorkbookLimitError();
        throw error;
      }
    } else {
      data = null;
    }
    total += data?.length ?? 0;
    cache.set(name, data);
    return data;
  };
}

function text(files: ZipReader, name: string): string | null {
  const data = files(name);
  return data ? data.toString("utf8") : null;
}
