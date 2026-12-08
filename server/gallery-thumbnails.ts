import sharp from 'sharp';
import type { MediaStore } from './media.ts';

const thumbnails = new Map<string, Promise<Buffer>>();

export function galleryThumbnail(media: MediaStore, id: string) {
  const existing = thumbnails.get(id);
  if (existing) {
    thumbnails.delete(id);
    thumbnails.set(id, existing);
    return existing;
  }
  const pending = (async () => {
    if (await media.size(id) > 1_000_000) throw new Error('Gallery image exceeds thumbnail source limit.');
    const chunks: Buffer[] = [];
    for await (const chunk of media.open(id)) chunks.push(chunk);
    return sharp(Buffer.concat(chunks), { limitInputPixels: 4_000_000 })
      .rotate()
      .resize(320, 220, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 73 })
      .toBuffer();
  })();
  thumbnails.set(id, pending);
  if (thumbnails.size > 128) thumbnails.delete(thumbnails.keys().next().value!);
  void pending.catch(() => { if (thumbnails.get(id) === pending) thumbnails.delete(id); });
  return pending;
}
