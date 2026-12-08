import { createReadStream } from 'node:fs';
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';

export interface MediaStore {
  put(id: string, bytes: Buffer): Promise<void>;
  open(id: string, range?: { start: number; end: number }): Readable;
  size(id: string): Promise<number>;
  remove(id: string): Promise<void>;
}

export function localMediaStore(directory: string): MediaStore {
  return {
    async put(id, bytes) {
      await mkdir(directory, { recursive: true });
      await writeFile(join(directory, id), bytes, { flag: 'wx' });
    },
    open(id, range) { return createReadStream(join(directory, id), range); },
    async size(id) { return (await stat(join(directory, id))).size; },
    remove(id) { return unlink(join(directory, id)); },
  };
}

export const imageTypes = ['image/png', 'image/jpeg', 'image/webp'];
export const videoTypes = ['video/mp4', 'video/webm'];
export const videoLimit = 100 * 1024 * 1024;

export function identifyVideo(bytes: Buffer) {
  if (bytes.length >= 12 && bytes.toString('ascii', 4, 8) === 'ftyp') return 'video/mp4';
  if (bytes.subarray(0, 4).equals(Buffer.from('1a45dfa3', 'hex')) &&
    bytes.subarray(0, 64).includes(Buffer.from('webm'))) return 'video/webm';
  return null;
}

export function identifyImage(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}


export function uploadFilename(header: string | string[] | undefined): string | null {
  if (typeof header !== 'string' || header.length > 4096) return null;
  try {
    return decodeURIComponent(header).split(/[\\/]/).at(-1)?.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 255) || null;
  } catch { return null; }
}
