// Streams files into an uncompressed ZIP (photos and videos don't compress further).
// Always uses ZIP64 fields, so it works past 4 GB.
import { createReadStream } from 'node:fs';

export interface ZipEntry { name: string; path: string; size: number; crc: number; date: Date }

const LOCAL = 30 + 20, CENTRAL = 46 + 28, END = 56 + 20 + 22;
const MAX32 = 0xffffffff, MAX16 = 0xffff;

/** Exact size of the archive, so browsers can show progress. */
export const zipSize = (entries: ZipEntry[]) =>
  entries.reduce((sum, e) => sum + LOCAL + CENTRAL + 2 * Buffer.byteLength(e.name) + e.size, END);

const dosTime = (d: Date) => (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
const dosDate = (d: Date) => (Math.max(0, d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();

function localHeader(e: ZipEntry) {
  const name = Buffer.from(e.name), b = Buffer.alloc(LOCAL + name.length);
  b.writeUInt32LE(0x04034b50, 0); b.writeUInt16LE(45, 4); b.writeUInt16LE(0x0800, 6); b.writeUInt16LE(0, 8);
  b.writeUInt16LE(dosTime(e.date), 10); b.writeUInt16LE(dosDate(e.date), 12); b.writeUInt32LE(e.crc, 14);
  b.writeUInt32LE(MAX32, 18); b.writeUInt32LE(MAX32, 22); b.writeUInt16LE(name.length, 26); b.writeUInt16LE(20, 28);
  name.copy(b, 30);
  const x = 30 + name.length;
  b.writeUInt16LE(1, x); b.writeUInt16LE(16, x + 2); b.writeBigUInt64LE(BigInt(e.size), x + 4); b.writeBigUInt64LE(BigInt(e.size), x + 12);
  return b;
}

function centralHeader(e: ZipEntry, offset: number) {
  const name = Buffer.from(e.name), b = Buffer.alloc(CENTRAL + name.length);
  b.writeUInt32LE(0x02014b50, 0); b.writeUInt16LE(45, 4); b.writeUInt16LE(45, 6); b.writeUInt16LE(0x0800, 8); b.writeUInt16LE(0, 10);
  b.writeUInt16LE(dosTime(e.date), 12); b.writeUInt16LE(dosDate(e.date), 14); b.writeUInt32LE(e.crc, 16);
  b.writeUInt32LE(MAX32, 20); b.writeUInt32LE(MAX32, 24); b.writeUInt16LE(name.length, 28); b.writeUInt16LE(28, 30);
  b.writeUInt32LE(MAX32, 42);
  name.copy(b, 46);
  const x = 46 + name.length;
  b.writeUInt16LE(1, x); b.writeUInt16LE(24, x + 2);
  b.writeBigUInt64LE(BigInt(e.size), x + 4); b.writeBigUInt64LE(BigInt(e.size), x + 12); b.writeBigUInt64LE(BigInt(offset), x + 20);
  return b;
}

function endRecords(count: number, size: number, offset: number) {
  const b = Buffer.alloc(END);
  b.writeUInt32LE(0x06064b50, 0); b.writeBigUInt64LE(44n, 4); b.writeUInt16LE(45, 12); b.writeUInt16LE(45, 14);
  b.writeBigUInt64LE(BigInt(count), 24); b.writeBigUInt64LE(BigInt(count), 32); b.writeBigUInt64LE(BigInt(size), 40); b.writeBigUInt64LE(BigInt(offset), 48);
  b.writeUInt32LE(0x07064b50, 56); b.writeBigUInt64LE(BigInt(offset + size), 64); b.writeUInt32LE(1, 72);
  b.writeUInt32LE(0x06054b50, 76); b.writeUInt16LE(MAX16, 84); b.writeUInt16LE(MAX16, 86); b.writeUInt32LE(MAX32, 88); b.writeUInt32LE(MAX32, 92);
  return b;
}

export async function* zip(entries: ZipEntry[]) {
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const header = localHeader(entry);
    central.push(centralHeader(entry, offset));
    yield header;
    yield* createReadStream(entry.path) as AsyncIterable<Buffer>;
    offset += header.length + entry.size;
  }
  const directory = Buffer.concat(central);
  yield directory;
  yield endRecords(entries.length, directory.length, offset);
}
