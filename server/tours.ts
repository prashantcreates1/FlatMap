import { projectAccess, requestUser } from './auth.ts';
import Fastify from 'fastify';
import type { FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import type pg from 'pg';
import { randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { access, cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { Transform } from 'node:stream';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import yauzl from 'yauzl';
import type { Entry } from 'yauzl';
import { z } from 'zod';
import { uploadFilename } from './media.ts';

const root = resolve('.local', 'vr-tours');
const stagingRoot = resolve('.local', 'vr-staging');
const tourPort = Number(process.env.STUDIO_TOUR_PORT ?? 4311);
const tourHost = '127.0.0.1:' + tourPort;
const origin = 'http://' + tourHost;
const uploadLimit = 512 * 1024 * 1024;
const extractedLimit = 2 * 1024 * 1024 * 1024;
const extensions = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.jpg', '.jpeg',
  '.png', '.webp', '.gif', '.ico', '.svg', '.mp3', '.m4a', '.wav', '.ogg', '.woff', '.woff2', '.txt', '.md', '.license']);
const params = z.object({ project: z.uuid() });
const buildManifest = z.object({
  tourName: z.string().trim().min(1).max(250),
  entryFile: z.string().regex(/^[a-z0-9_-]+\.html$/i),
  dataFile: z.string().regex(/^[a-z0-9_-]+\.js$/i),
});

class TourUploadError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

function fileParts(name: string) {
  const parts = name.replace(/\/$/, '').split('/');
  if (parts.some(part => !part || part === '.' || part === '..' ||
    !/^[a-z0-9_. -]+$/i.test(part) || /[. ]$/.test(part) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) {
    throw new TourUploadError('The VR ZIP contains an unsupported file path.');
  }
  return parts;
}

async function unpack(zipPath: string, output: string) {
  const zip = await new Promise<yauzl.ZipFile | undefined>((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, strictFileNames: true, autoClose: false },
      (error, result) => error ? reject(error) : resolve(result));
  });
  if (!zip) throw new TourUploadError('Could not open the VR ZIP.');
  const files = new Set<string>();
  let size = 0;
  try {
    if (zip.entryCount > 50_000) throw new TourUploadError('The VR ZIP has too many files.');
    const next = () => new Promise<Entry | undefined>((resolve, reject) => {
      function clear() { zip!.off('entry', entry); zip!.off('end', end); zip!.off('error', error); }
      function entry(value: Entry) { clear(); resolve(value); }
      function end() { clear(); resolve(undefined); }
      function error(value: Error) { clear(); reject(value); }
      zip!.once('entry', entry).once('end', end).once('error', error);
      zip!.readEntry();
    });
    for (let entry = await next(); entry; entry = await next()) {
      const parts = fileParts(entry.fileName);
      if (entry.fileName.endsWith('/')) continue;
      if (((entry.externalFileAttributes >>> 16) & 0o170000) === 0o120000) {
        throw new TourUploadError('The VR ZIP includes a symbolic link: ' + entry.fileName);
      }
      const filename = parts.at(-1)!.toLowerCase();
      if (filename === 'thumbs.db' || filename === 'desktop.ini' || filename === '.ds_store') continue;
      if (!extensions.has(extname(filename))) {
        throw new TourUploadError('The VR ZIP includes a file that cannot be published: ' + entry.fileName);
      }
      const name = entry.fileName.toLowerCase();
      if (name === 'studio-package.json' || files.has(name)) throw new TourUploadError('The VR ZIP has duplicate file names.');
      files.add(name);
      size += entry.uncompressedSize;
      if (size > extractedLimit) throw new TourUploadError('The extracted VR tour exceeds 2 GiB.', 413);
      await mkdir(resolve(output, ...parts.slice(0, -1)), { recursive: true });
      const stream = await promisify(zip.openReadStream.bind(zip))(entry);
      if (!stream) throw new TourUploadError('A file in the VR ZIP could not be read.');
      await pipeline(stream, createWriteStream(resolve(output, ...parts), { flags: 'wx' }));
    }
    if (!files.has('tour-build.json') || ![...files].some(name => name.startsWith('tiles/'))) {
      throw new TourUploadError('Choose the ZIP from Hashtag Immersive’s Export tour button.');
    }
    const manifest = buildManifest.parse(JSON.parse(await readFile(resolve(output, 'tour-build.json'), 'utf8')));
    if (!files.has(manifest.entryFile.toLowerCase()) || !files.has(manifest.dataFile.toLowerCase())) {
      throw new TourUploadError('The VR ZIP is missing its viewer or scene data.');
    }
    return manifest;
  } finally { zip.close(); }
}

type TourPackage = { id: string; name: string; url: string; filename?: string | null };

export function validateTourBackupFile(name: string) {
  const filename = fileParts(name).at(-1)!;
  if (!extensions.has(extname(filename).toLowerCase())) throw new TourUploadError('The backup contains an unsupported VR tour file.');
}

export async function restoreTourBackup(source: string, project: string, id: string) {
  const manifest = await (async () => {
    try {
      const manifest = buildManifest.parse(JSON.parse(await readFile(resolve(source, 'tour-build.json'), 'utf8')));
      await Promise.all([manifest.entryFile, manifest.dataFile].map(name => access(resolve(source, name))));
      return manifest;
    } catch {
      throw new TourUploadError('A VR tour in the backup is missing its viewer files.');
    }
  })();
  const destination = resolve(root, project, id);
  const saved = await readFile(resolve(source, 'studio-package.json'), 'utf8').then(contents =>
    z.object({ filename: z.string().max(255).nullish() }).safeParse(JSON.parse(contents))).catch(() => undefined);
  const filename = saved?.success ? saved.data.filename : undefined;
  const item = { id, filename, name: manifest.tourName, url: origin + '/' + project + '/' + id + '/' + manifest.entryFile };
  await cp(source, destination, { recursive: true, filter: path => path !== resolve(source, 'studio-package.json') });
  await writeFile(resolve(destination, 'studio-package.json'), JSON.stringify(item), { flag: 'wx' });
  return item.url;
}

export async function deleteProjectTours(project: string) {
  await rm(resolve(root, project), { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
}

export async function registerTours(app: FastifyInstance, pool: pg.Pool) {
  await mkdir(root, { recursive: true });
  await mkdir(stagingRoot, { recursive: true });
  const viewer = Fastify();
  viewer.addHook('onRequest', async (req, reply) => {
    if (req.headers.host !== tourHost) return reply.code(403).send();
    const parts = req.url.split('?')[0].split('/').slice(1);
    let safePath = false;
    try { safePath = parts.every(part => !/[\\/]/.test(decodeURIComponent(part)) && !['.', '..'].includes(decodeURIComponent(part))); }
    catch {}
    if (!safePath) return reply.code(404).send();
    const project = parts[0];
    if (!z.uuid().safeParse(project).success || !await projectAccess(pool, await requestUser(pool, req), project, true)) {
      return reply.code(404).send();
    }
    reply.header('Cache-Control', 'private, no-cache');
  });
  await viewer.register(fastifyStatic, {
    root, index: false, dotfiles: 'deny',
    setHeaders(response) {
      response.header('X-Content-Type-Options', 'nosniff');
      response.header('X-Frame-Options', 'DENY');
    },
  });
  app.addHook('onClose', async () => viewer.close());
  await viewer.listen({ host: '127.0.0.1', port: tourPort });

  app.addContentTypeParser('application/zip', (_request, payload, done) => done(null, payload));
  app.get('/api/projects/:project/vr-packages', async req => {
    const { project } = params.parse(req.params);
    const entries = await readdir(resolve(root, project), { withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    const packages = await Promise.all(entries.filter(entry => entry.isDirectory() && z.uuid().safeParse(entry.name).success)
      .map(async entry => {
        const contents = await readFile(resolve(root, project, entry.name, 'studio-package.json'), 'utf8').catch(error => {
          if (error.code === 'ENOENT') return undefined;
          throw error;
        });
        return contents ? JSON.parse(contents) as TourPackage : undefined;
      }));
    return packages.flatMap(item => item ? [{ ...item, url: item.url.replace(/^http:\/\/localhost:\d+/, origin) }] : []);
  });
  app.post('/api/projects/:project/vr-packages', async (req, reply) => {
    const { project } = params.parse(req.params);
    if (req.headers['content-type'] !== 'application/zip') {
      return reply.code(415).send({ message: 'Choose a VR tour ZIP file.' });
    }
    if (Number(req.headers['content-length']) > uploadLimit) {
      return reply.code(413).send({ message: 'The VR ZIP must be 512 MiB or smaller.' });
    }
    if (!(await pool.query('SELECT id FROM projects WHERE id = $1', [project])).rowCount) {
      return reply.code(404).send({ message: 'Project not found.' });
    }
    const id = randomUUID();
    const staging = resolve(stagingRoot, id);
    const output = resolve(staging, 'viewer');
    await mkdir(output, { recursive: true });
    try {
      const zipPath = resolve(staging, 'upload.zip');
      let size = 0;
      const limit = new Transform({ transform(chunk: Buffer, _encoding, callback) {
        size += chunk.length;
        if (size > uploadLimit) callback(new TourUploadError('The VR ZIP must be 512 MiB or smaller.', 413));
        else callback(null, chunk);
      } });
      await pipeline(req.body as Readable, limit, createWriteStream(zipPath, { flags: 'wx' }));
      const manifest = await unpack(zipPath, output).catch(error => {
        if (error instanceof TourUploadError) throw error;
        throw new TourUploadError('Could not read this VR tour ZIP. Export it again from Hashtag Immersive.');
      });
      const item = { id, filename: uploadFilename(req.headers['x-upload-filename']), name: manifest.tourName, url: origin + '/' + project + '/' + id + '/' + manifest.entryFile };
      const destination = resolve(root, project, id);
      const client = await pool.connect();
      let publishing = false;
      try {
        await client.query('BEGIN');
        if (!(await client.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [project])).rowCount) {
          throw new TourUploadError('Project not found.', 404);
        }
        await mkdir(resolve(root, project), { recursive: true });
        publishing = true;
        await cp(output, destination, { recursive: true, force: false, errorOnExist: true });
        await writeFile(resolve(destination, 'studio-package.json'), JSON.stringify(item), { flag: 'wx' });
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        if (publishing) await rm(destination, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
        throw error;
      } finally { client.release(); }
      return reply.code(201).send(item);
    } finally { await rm(staging, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 }); }
  });
}
