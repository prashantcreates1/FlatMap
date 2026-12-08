import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import yazl from 'yazl';
import { z } from 'zod';
import { identifyImage, identifyVideo } from './media.ts';
import type { MediaStore } from './media.ts';
import { validateTourBackupFile, restoreTourBackup } from './tours.ts';
import { emptyGallery, galleryEntry, galleryPanelPlacement, galleryUpdate, mapPresentationInput, visitorPanelDefaults } from '../shared/visitor-gallery.ts';

const storedGallery = z.object({ hiddenConnectivity: z.array(z.uuid()), hiddenGallery: z.array(z.uuid()), entries: z.array(galleryEntry),
  placement: galleryPanelPlacement.optional(), showImageNames: z.boolean().optional(), openByDefault: visitorPanelDefaults.optional(),
  mapPresentation: mapPresentationInput.optional() })
  .refine(gallery => galleryUpdate.safeParse(gallery).success, 'Invalid gallery hierarchy.');

const tables = ['projects', 'sections', 'hotspots', 'apartment_requests'] as const;
const tourRoot = resolve('.local', 'vr-tours');
const limit = 8 * 1024 ** 3;
const uuid = z.uuid();
const row = z.object({ id: uuid }).passthrough();
const backup = z.object({
  version: z.literal(1),
  projects: z.tuple([row.extend({ name: z.string().min(1).max(100), visitor_gallery: storedGallery.optional() })]),
  sections: z.array(row).max(6000),
  hotspots: z.array(row),
  apartment_requests: z.array(row),
  media: z.array(z.object({ id: uuid, mime: z.string(), filename: z.string().max(255).nullish() })),
});

function invalid(message: string): never {
  throw Object.assign(new Error(message), { statusCode: 400 });
}

async function addDirectory(zip: yazl.ZipFile, directory: string, prefix: string) {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, item.name);
    const name = prefix + '/' + item.name;
    if (item.isDirectory()) await addDirectory(zip, path, name);
    else if (item.isFile()) zip.addFile(path, name, { compress: false });
  }
}

async function unpack(path: string, directory: string) {
  const zip = await new Promise<yauzl.ZipFile>((done, fail) =>
    yauzl.open(path, { lazyEntries: true, autoClose: false, strictFileNames: true }, (error, archive) =>
      error || !archive ? fail(error) : done(archive)));
  let total = 0;
  const names = new Set<string>();
  try {
    if (zip.entryCount > 200_000) invalid('This backup has too many files.');
    for await (const entry of zip.eachEntry()) {
      const name = entry.fileName;
      if (name.endsWith('/')) continue;
      if (names.has(name.toLowerCase()) || ((entry.externalFileAttributes >>> 16) & 0o170000) === 0o120000) {
        invalid('The backup contains a duplicate file or symbolic link.');
      }
      names.add(name.toLowerCase());
      const parts = name.split('/');
      const isMedia = parts[0] === 'media' && parts.length === 2 && uuid.safeParse(parts[1]).success;
      const isTour = parts[0] === 'tours' && uuid.safeParse(parts[1]).success && parts.length >= 3;
      if (isTour) validateTourBackupFile(parts.slice(2).join('/'));
      else if (name !== 'project.json' && !isMedia) invalid('The ZIP is not a supported project backup.');
      total += entry.uncompressedSize;
      if (total > limit || (!isTour && entry.uncompressedSize > 128 * 1024 ** 2)) invalid('The project backup exceeds the supported size.');
      await mkdir(join(directory, ...parts.slice(0, -1)), { recursive: true });
      const stream = await new Promise<Readable>((done, fail) => zip.openReadStream(entry, (error, stream) =>
        error || !stream ? fail(error) : done(stream)));
      await pipeline(stream, createWriteStream(join(directory, ...parts), { flags: 'wx' }));
    }
  } finally { zip.close(); }
}

export function registerBackups(app: FastifyInstance, pool: pg.Pool, media: MediaStore) {
  app.get('/api/projects/:project/backup', async (req, reply) => {
    const { project } = z.object({ project: uuid }).parse(req.params);
    const client = await pool.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const data: Record<(typeof tables)[number], pg.QueryResultRow[]> = {
        projects: [], sections: [], hotspots: [], apartment_requests: [],
      };
      for (const table of tables) {
        const { rows } = await client.query('SELECT * FROM ' + table + ' WHERE ' +
          (table === 'projects' ? 'id' : 'project_id') + ' = $1 ORDER BY created_at, id', [project]);
        data[table] = rows;
      }
      if (!data.projects.length) return reply.code(404).send({ message: 'Project not found.' });
      const gallery = storedGallery.parse(data.projects[0].visitor_gallery);
      const images = [...new Set([data.projects[0].logo_id, ...gallery.entries.flatMap(item => item.kind === 'image' ? [item.imageId] : []), ...data.sections.flatMap(
        scene => [scene.image_id, scene.unit_plan_id, scene.video_id],
      )].filter(Boolean))];
      const { rows: records } = await client.query('SELECT * FROM media WHERE id = ANY($1::uuid[])', [images]);
      const zip = new yazl.ZipFile();
      zip.addBuffer(Buffer.from(JSON.stringify({ version: 1, ...data, media: records })), 'project.json');
      for (const record of records) zip.addFile(resolve('.local', 'media', record.id), 'media/' + record.id, { compress: false });
      const tours = await readdir(join(tourRoot, project), { withFileTypes: true }).catch(error => {
        if (error.code === 'ENOENT') return [];
        throw error;
      });
      for (const tour of tours) {
        if (tour.isDirectory() && uuid.safeParse(tour.name).success) {
          await addDirectory(zip, join(tourRoot, project, tour.name), 'tours/' + tour.name);
        }
      }
      zip.on('error', error => (zip.outputStream as Readable).destroy(error));
      zip.end();
      const filename = data.projects[0].name.replace(/[^a-z0-9_-]+/gi, '-').slice(0, 80) || 'project';
      return reply.header('Cache-Control', 'no-store').header('Content-Disposition', 'attachment; filename="' + filename + '.tour-project.zip"')
        .type('application/zip').send(zip.outputStream);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }
  });

  app.post('/api/project-backups', async (req, reply) => {
    if (req.headers['content-type'] !== 'application/zip') return reply.code(415).send({ message: 'Choose a project backup ZIP.' });
    if (Number(req.headers['content-length']) > limit) return reply.code(413).send({ message: 'The project backup exceeds 8 GiB.' });
    const staging = await mkdtemp(join(tmpdir(), 'tour-backup-'));
    const project = randomUUID();
    const copiedMedia: string[] = [];
    let committed = false;
    try {
      const archive = join(staging, 'backup.zip');
      let bytes = 0;
      await pipeline(req.body as Readable, new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          bytes += chunk.length;
          if (bytes > limit) callback(Object.assign(new Error('The project backup exceeds 8 GiB.'), { statusCode: 413 }));
          else callback(null, chunk);
        },
      }), createWriteStream(archive));
      const extracted = join(staging, 'files');
      const data = await (async () => {
        try {
          await unpack(archive, extracted);
          return backup.parse(JSON.parse(await readFile(join(extracted, 'project.json'), 'utf8')));
        } catch (error) {
          if (error instanceof Error && 'statusCode' in error) throw error;
          invalid('Choose a valid project backup ZIP from Save project backup.');
        }
      })();
      const source = data.projects[0];
      const ids = new Map<string, string>([[source.id, project]]);
      for (const item of [...data.sections, ...data.hotspots, ...data.apartment_requests, ...data.media]) {
        if (ids.has(item.id)) invalid('The backup contains duplicate record IDs.');
        ids.set(item.id, randomUUID());
      }
      const reference = (id: unknown) => id == null ? null : ids.get(String(id)) ?? invalid('The backup contains a missing record reference.');
      const restoredTours = new Map<string, string>();
      const tourFolder = join(extracted, 'tours');
      for (const id of await readdir(tourFolder).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error))) {
        const url = await restoreTourBackup(join(tourFolder, id), project, id);
        restoredTours.set(id, url);
      }
      const tourURL = (value: unknown) => {
        if (typeof value !== 'string' || !value) return null;
        const match = /^http:\/\/(?:localhost|127\.0\.0\.1):(\d+)\/([^/]+)\/([^/]+)\//.exec(value);
        if (match?.[2] === source.id) {
          const restored = restoredTours.get(match[3]);
          if (restored) return restored;
          if (['4311', '4321', process.env.STUDIO_TOUR_PORT].includes(match[1])) invalid('A linked VR tour is missing from this backup.');
        }
        try { if (['http:', 'https:'].includes(new URL(value).protocol)) return value; } catch {}
        return invalid('The backup contains an invalid VR tour link.');
      };
      const intro = source.visitor_intro as { cityId?: string; areaId?: string; start?: string; sequence?: string[] } | undefined;
      const gallery = source.visitor_gallery ?? emptyGallery;
      const remapScenes = (scenes: string[]) => scenes.flatMap(id => ids.get(id) ?? []);
      const projects = [{ ...source, id: project, published: false, map_library: source.map_library ?? {}, logo_id: reference(source.logo_id), tour_url: tourURL(source.tour_url),
        visitor_gallery: { ...gallery, entries: gallery.entries.map(item => item.kind === 'image' ? { ...item, imageId: reference(item.imageId) } : item),
          placement: Object.fromEntries(Object.entries(gallery.placement ?? {}).flatMap(([id, placement]) =>
            ids.has(id) ? [[ids.get(id), placement]] : [])),
          hiddenConnectivity: remapScenes(gallery.hiddenConnectivity), hiddenGallery: remapScenes(gallery.hiddenGallery) },
        ...(intro ? { visitor_intro: { ...intro, cityId: reference(intro.cityId), areaId: reference(intro.areaId),
          sequence: intro.sequence?.map(stage => ['site', 'city', 'area'].includes(stage) ? stage : reference(stage)) } } : {}) }];
      const sections = data.sections.map(scene => ({ ...scene, id: reference(scene.id), project_id: project, image_id: reference(scene.image_id),
        unit_plan_id: reference(scene.unit_plan_id), video_id: reference(scene.video_id), video_end: scene.video_end ?? "loop", parent_id: reference(scene.parent_id), angle_of: reference(scene.angle_of), tour_url: tourURL(scene.tour_url) }));
      const hotspots = data.hotspots.map(item => ({ ...item, id: reference(item.id), project_id: project, section_id: reference(item.section_id),
        target_id: reference(item.target_id), tower_id: reference(item.tower_id) }));
      const requests = data.apartment_requests.map(item => ({ ...item, review_status: item.review_status ?? 'enquiry', id: reference(item.id), project_id: project, apartment_id: reference(item.apartment_id) }));
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        for (const image of data.media) {
          const content = await readFile(join(extracted, 'media', image.id)).catch(() => invalid('An image is missing from the backup.'));
          if ((identifyImage(content) ?? identifyVideo(content)) !== image.mime) invalid('The backup contains an invalid image or video.');
          const id = reference(image.id)!;
          await media.put(id, content);
          copiedMedia.push(id);
          await client.query('INSERT INTO media (id, mime, filename) VALUES ($1, $2, $3)', [id, image.mime, image.filename ?? null]);
        }
        const records = [projects, sections, hotspots, requests];
        for (let i = 0; i < tables.length; i++) {
          const table = tables[i];
          await client.query('INSERT INTO ' + table + ' SELECT * FROM jsonb_populate_recordset(NULL::' + table + ', $1::jsonb)',
            [JSON.stringify(records[i])]);
        }
        await client.query('COMMIT');
        committed = true;
      } catch (error) {
        await client.query('ROLLBACK');
        if (error instanceof Error && 'code' in error && /^2[23]/.test(String(error.code))) invalid('The project backup contains invalid records or links.');
        throw error;
      } finally { client.release(); }
      return reply.code(201).send({ id: project, name: source.name });
    } finally {
      if (!committed) {
        await Promise.allSettled(copiedMedia.map(id => media.remove(id)));
        await rm(join(tourRoot, project), { recursive: true, force: true, maxRetries: 5 });
      }
      await rm(staging, { recursive: true, force: true, maxRetries: 5 });
    }
  });
}
