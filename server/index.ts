import { registerAuth } from './auth.ts';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import type { Section } from '../shared/model.ts';
import { towerLayoutKey, mapLibraryItemInput, mapPhotos, apartmentPriceInput, hotspotInput, point, label, statuses, structureInput, towerDetailsInput, floorInput, newFloorInput, projectAppearanceInput, inventoryPaletteInput, inventoryStatusInput, outlineStyleInput, blockFormInput, unitBlockFormInput } from '../shared/model.ts';
import { galleryUpdate, type VisitorGallery } from '../shared/visitor-gallery.ts';
import { galleryThumbnail } from './gallery-thumbnails.ts';
import { hotspotColumns, sectionColumns } from './records.ts';
import { registerViewer } from './viewer.ts';
import { deleteProjectTours, registerTours } from './tours.ts';
import { registerBackups } from './backups.ts';
import { identifyImage, identifyVideo, imageTypes, localMediaStore, uploadFilename, videoLimit, videoTypes } from './media.ts';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is required. Run npm run db:setup.');
const pool = new pg.Pool({ connectionString, connectionTimeoutMillis: 5000 });
const media = localMediaStore(resolve('.local/media'));
const app = Fastify({
  logger: {
    serializers: {
      req: request => ({ method: request.method, url: request.url?.split('?')[0] }),
    },
  },
  requestTimeout: 30_000,
});
const id = z.uuid();
const studioPort = Number(process.env.STUDIO_PORT ?? 4310);
const allowedHosts = new Set(['127.0.0.1:5173', '127.0.0.1:' + studioPort]);
const allowedOrigins = new Set([...allowedHosts].map(host => 'http://' + host));

app.addHook('onClose', async () => pool.end());
app.addHook('onRequest', async (req, reply) => {
  reply.header('X-Content-Type-Options', 'nosniff')
    .header('X-Frame-Options', 'DENY')
    .header('Referrer-Policy', 'strict-origin-when-cross-origin');
  if (req.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
  const publicTourNavigation = req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate' &&
    req.headers['sec-fetch-dest'] === 'document' && req.url.startsWith('/?tour=');
  if (!allowedHosts.has(req.headers.host ?? '') ||
      (req.headers.origin && !allowedOrigins.has(req.headers.origin)) ||
      (req.headers['sec-fetch-site'] === 'cross-site' && !publicTourNavigation)) {
    return reply.code(403).send({ message: 'Local requests only.' });
  }
});
app.setErrorHandler((error, req, reply) => {
  if (error instanceof z.ZodError) return reply.code(400).send({ message: error.issues[0].message });
  const status = error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number'
    ? error.statusCode : 500;
  if (status >= 500) req.log.error(error);
  const message = status < 500 && error instanceof Error ? error.message : 'Server error. Check the API terminal.';
  return reply.code(status).send({ message });
});
app.addContentTypeParser(imageTypes, { parseAs: 'buffer', bodyLimit: 20 * 1024 * 1024 },
  (_request, body, done) => done(null, body));

app.addContentTypeParser(videoTypes, { parseAs: 'buffer', bodyLimit: videoLimit },
  (_request, body, done) => done(null, body));

const nameInput = z.object({ name: label }).strict();
const projectParams = z.object({ project: id });
const sectionParams = projectParams.extend({ section: id });
const hotspotParams = sectionParams.extend({ hotspot: id });
const projectInput = nameInput.extend({ towers: structureInput.optional() });
const missing = { message: 'Item not found.' };

registerAuth(app, pool);
registerViewer(app, pool);

app.get('/api/health', async () => {
  await pool.query('SELECT 1');
  return { ready: true };
});
app.get('/api/projects', async req => (await pool.query(
  'SELECT id, name, published FROM projects p WHERE $1 OR EXISTS ' +
  '(SELECT 1 FROM project_members m WHERE m.project_id=p.id AND m.user_id=$2) ORDER BY created_at DESC',
  [req.studioUser?.role === 'admin', req.studioUser?.id])).rows);
type SceneRecord = { id: string; name: string; kind: string; parent_id: string; number: number | null; status?: string };

function floorRecords(towerId: string, floor: z.output<typeof floorInput>, status: z.output<typeof newFloorInput>['initialStatus']): SceneRecord[] {
  const floorId = floor.existingSectionId ?? randomUUID();
  return [
    { id: floorId, name: floor.name, kind: 'Floor', parent_id: towerId, number: floor.number },
    ...Array.from({ length: floor.flats }, (_, index) => ({
      id: randomUUID(), name: String(floor.number) + String(index + 1).padStart(2, '0'),
      kind: 'Unit', parent_id: floorId, number: index + 1, status,
    })),
  ];
}

async function writeStructure(client: pg.PoolClient, projectId: string, records: SceneRecord[]) {
  return client.query(`
    INSERT INTO sections (id, project_id, name, kind, parent_id, scene_number, inventory_status)
    SELECT id, $1, name, kind, parent_id, number, COALESCE(status, 'Unspecified')
    FROM jsonb_to_recordset($2::jsonb) AS r(id uuid, name text, kind text, parent_id uuid, number integer, status text)
    ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, kind = EXCLUDED.kind, parent_id = EXCLUDED.parent_id, scene_number = EXCLUDED.scene_number
    RETURNING ` + sectionColumns, [projectId, JSON.stringify(records)]);
}

async function generateStructure(client: pg.PoolClient, projectId: string, overview: string,
  towers: z.output<typeof structureInput>) {
  const adopted = towers.flatMap(tower => [tower.existingSectionId, ...tower.floors.map(floor => floor.existingSectionId)]).filter(Boolean);
  if (adopted.length) {
    const valid = await client.query(
      "SELECT id FROM sections WHERE project_id = $1 AND id = ANY($2::uuid[]) AND kind = 'Custom' AND angle_of IS NULL FOR UPDATE",
      [projectId, adopted]);
    if (valid.rowCount !== adopted.length) return false;
  }
  const records = towers.flatMap(tower => {
    const towerId = tower.existingSectionId ?? randomUUID();
    return [
      { id: towerId, name: tower.name, kind: 'Tower', parent_id: overview, number: null },
      ...tower.floors.flatMap(floor => floorRecords(towerId, floor, tower.initialStatus)),
    ];
  });
  await writeStructure(client, projectId, records);
  return true;
}

app.post('/api/projects', async (req, reply) => {
  const { name, towers } = projectInput.parse(req.body);
  if (towers?.some(tower => tower.existingSectionId || tower.floors.some(floor => floor.existingSectionId))) return reply.code(400).send({ message: 'Only existing projects can reuse a saved scene.' });
  const project = { id: randomUUID(), name };
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('INSERT INTO projects (id, name) VALUES ($1, $2)', [project.id, name]);
    const overview = randomUUID();
    await client.query("INSERT INTO sections (id, project_id, name, kind) VALUES ($1, $2, 'Site overview', 'Overview')", [overview, project.id]);
    if (towers) await generateStructure(client, project.id, overview, towers);
    if (req.studioUser?.role === 'editor') await client.query('INSERT INTO project_members VALUES ($1,$2)', [project.id, req.studioUser.id]);
    await client.query('COMMIT');
    return reply.code(201).send(project);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});
app.get('/api/projects/:project', async (req, reply) => {
  const { project } = projectParams.parse(req.params);
  const { rows: [record] } = await pool.query('SELECT id, name, published, tour_url AS "tourUrl", logo_id AS "logoId", visitor_intro AS "visitorIntro", visitor_gallery AS "visitorGallery", block_form AS "blockForm", inventory_palette AS "inventoryPalette", appearance, map_library AS "mapLibrary" FROM projects WHERE id = $1', [project]);
  if (!record) return reply.code(404).send(missing);
  const { rows: sections } = await pool.query('SELECT ' + sectionColumns + ' FROM sections WHERE project_id = $1 ORDER BY (kind = \'Overview\') DESC, created_at, id', [project]);
  return { ...record, sections };
});
const tourLinkInput = z.object({
    tourUrl: z.string().trim().max(2048).url().refine(value => /^https?:\/\//i.test(value)).nullable(),
  }).strict();

app.put('/api/projects/:project/publish', async (req, reply) => {
  const { project } = projectParams.parse(req.params);
  const { published } = z.object({ published: z.boolean() }).strict().parse(req.body);
  const { rows: [record] } = await pool.query(
    'UPDATE projects SET published=$2 WHERE id=$1 RETURNING published', [project, published]);
  return record ?? reply.code(404).send(missing);
});

app.put('/api/projects/:project/name', async (req, reply) => {
  const { project } = projectParams.parse(req.params);
  const { name } = nameInput.parse(req.body);
  const { rows: [updated] } = await pool.query('UPDATE projects SET name = $2 WHERE id = $1 RETURNING id, name', [project, name]);
  return updated ?? reply.code(404).send(missing);
});

app.put('/api/projects/:project/tour', async (req, reply) => {
  const { project } = projectParams.parse(req.params);
  const { tourUrl } = tourLinkInput.parse(req.body);
  const { rows: [record] } = await pool.query(
    'UPDATE projects SET tour_url = $2 WHERE id = $1 RETURNING tour_url AS "tourUrl"', [project, tourUrl]);
  return record ?? reply.code(404).send(missing);
});
app.put('/api/projects/:project/inventory-palette', async (req, reply) => {
  const { project } = projectParams.parse(req.params);
  const palette = inventoryPaletteInput.parse(req.body);
  const result = await pool.query('UPDATE projects SET inventory_palette = $2 WHERE id = $1', [project, palette]);
  return result.rowCount ? palette : reply.code(404).send(missing);
});

app.get('/api/projects/:project/map-categories', async req => {
  const { project } = projectParams.parse(req.params);
  const { rows } = await pool.query<{ category: string }>(
    "SELECT DISTINCT map_details->>'customCategory' AS category FROM hotspots " +
    "WHERE project_id = $1 AND map_details->>'category' = 'Custom' AND LENGTH(map_details->>'customCategory') BETWEEN 1 AND 50",
    [project]);
  return rows.map(item => item.category);
});

app.put('/api/projects/:project/map-library', async (req, reply) => {
  const { project } = z.object({ project: z.uuid() }).parse(req.params);
  const item = mapLibraryItemInput.parse(req.body);
  for (const photo of mapPhotos(item.details)) {
    const [type, base64] = photo.split(';base64,');
    if (identifyImage(Buffer.from(base64, 'base64')) !== type.slice(5)) {
      return reply.code(400).send({ message: 'Choose a valid hotspot image.' });
    }
  }
  const { rows: [saved] } = await pool.query(
    'UPDATE projects SET map_library = map_library || jsonb_build_object($2::text, $3::jsonb) WHERE id = $1 RETURNING map_library AS "mapLibrary"',
    [project, item.id, JSON.stringify(item)]);
  return saved ?? reply.code(404).send({ message: 'Project not found.' });
});

app.put('/api/projects/:project/visitor-gallery', { bodyLimit: 32 * 1024 * 1024 }, async (req, reply) => {
  const { project } = projectParams.parse(req.params);
  const { entries, ...panels } = galleryUpdate.parse(req.body);
  const created: string[] = [];
  let removed: string[] = [];
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [record] } = await client.query<{ visitor_gallery: VisitorGallery }>(
      'SELECT visitor_gallery FROM projects WHERE id = $1 FOR UPDATE', [project]);
    if (!record) {
      await client.query('ROLLBACK');
      return reply.code(404).send(missing);
    }
    const previous = new Set(record.visitor_gallery.entries.flatMap(item => item.kind === 'image' ? [item.imageId] : []));
    const next: VisitorGallery = { ...panels, entries: [] };
    for (const item of entries) {
      if (item.kind !== 'image') { next.entries.push(item); continue; }
      const { upload, imageId, ...metadata } = item;
      if (upload) {
        const [type, content] = upload.split(';base64,');
        const bytes = Buffer.from(content, 'base64');
        const mime = identifyImage(bytes);
        if (mime !== type.slice(5)) throw Object.assign(new Error('Choose a valid gallery image.'), { statusCode: 415 });
        const id = randomUUID();
        await media.put(id, bytes);
        created.push(id);
        await client.query('INSERT INTO media (id, mime, filename) VALUES ($1, $2, $3)', [id, mime, metadata.title]);
        next.entries.push({ ...metadata, imageId: id });
      } else if (imageId && previous.has(imageId)) next.entries.push({ ...metadata, imageId });
      else throw Object.assign(new Error('The gallery image is no longer available. Reload and try again.'), { statusCode: 409 });
    }
    const kept = new Set(next.entries.flatMap(item => item.kind === 'image' ? [item.imageId] : []));
    removed = [...previous].filter(id => !kept.has(id));
    await client.query('UPDATE projects SET visitor_gallery = $2::jsonb WHERE id = $1', [project, JSON.stringify(next)]);
    if (removed.length) await client.query('DELETE FROM media WHERE id = ANY($1::uuid[])', [removed]);
    await client.query('COMMIT');
    for (const id of removed) await media.remove(id).catch(error => req.log.warn(error));
    return next;
  } catch (error) {
    await client.query('ROLLBACK');
    await Promise.allSettled(created.map(id => media.remove(id)));
    throw error;
  } finally { client.release(); }
});

app.put('/api/projects/:project/appearance', async (req, reply) => {
  const { project } = projectParams.parse(req.params);
  const appearance = projectAppearanceInput.parse(req.body);
  const { rows: [record] } = await pool.query(
    'UPDATE projects SET appearance = $2::jsonb WHERE id = $1 RETURNING appearance',
    [project, JSON.stringify(appearance)]);
  return record ?? reply.code(404).send(missing);
});

app.put('/api/projects/:project/visitor-intro', async (req, reply) => {
  const { project } = projectParams.parse(req.params);
  const field = z.object({ sceneId: id.nullable(), name: label.nullable() }).strict();
  const { city, area, start, sequence, openings } = z.object({
    city: field, area: field, start: z.enum(['city', 'area', 'site']),
    openings: z.array(z.object({ id, name: label }).strict()).max(29).default([]),
    sequence: z.array(z.union([z.enum(['city', 'area', 'site']), id])).min(1).max(30).optional(),
  })
    .strict().refine(input => new Set(input.openings.map(opening => opening.id)).size === input.openings.length &&
      input.openings.every(opening => input.sequence?.includes(opening.id)) &&
      (!input.city.sceneId || input.city.sceneId !== input.area.sceneId) &&
      (input.start === 'site' || Boolean(input[input.start].name)) &&
    (!input.sequence || (input.sequence.includes('site') && new Set(input.sequence).size === input.sequence.length &&
      (!input.sequence.includes('city') || input.city.name) && (!input.sequence.includes('area') || input.area.name)))).parse(req.body);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [record] } = await client.query(
      'SELECT visitor_intro FROM projects WHERE id = $1 FOR UPDATE', [project]);
    if (!record) {
      await client.query('ROLLBACK');
      return reply.code(404).send(missing);
    }
    const scenes = [];
    for (const [stage, input] of [['city', city], ['area', area]] as const) {
      if (!input.name) { scenes.push(null); continue; }
      const sceneId = input.sceneId ?? randomUUID();
      if (input.sceneId && record.visitor_intro[stage + 'Id'] !== input.sceneId) {
        await client.query('ROLLBACK');
        return reply.code(409).send({ message: 'Tour entry settings changed. Reload the project and try again.' });
      }
      const { rows: [scene] } = await client.query(
        input.sceneId
          ? "UPDATE sections SET name = $3 WHERE project_id = $1 AND id = $2 AND kind = 'Custom' AND angle_of IS NULL RETURNING " + sectionColumns
          : "INSERT INTO sections (project_id, id, name, kind) VALUES ($1, $2, $3, 'Custom') RETURNING " + sectionColumns,
        [project, sceneId, input.name]);
      if (!scene) {
        await client.query('ROLLBACK');
        return reply.code(409).send({ message: 'The location scene is no longer available.' });
      }
      scenes.push(scene);
    }
    for (const opening of openings) {
      const { rowCount: duplicate } = await client.query(
        "SELECT 1 FROM sections WHERE project_id = $1 AND id <> $2 AND kind = 'Custom' AND angle_of IS NULL AND lower(trim(name)) = lower($3)",
        [project, opening.id, opening.name]);
      if (duplicate && !record.visitor_intro.sequence?.includes(opening.id)) {
        await client.query('ROLLBACK');
        return reply.code(409).send({ message: 'A custom view already uses that name. Add the existing view or choose another name.' });
      }
      const { rows: [scene] } = await client.query(
        "INSERT INTO sections (project_id, id, name, kind) VALUES ($1, $2, $3, 'Custom') " +
        "ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name WHERE sections.project_id = $1 AND sections.kind = 'Custom' " +
        "AND sections.angle_of IS NULL AND sections.name = EXCLUDED.name RETURNING " + sectionColumns,
        [project, opening.id, opening.name]);
      if (scene) scenes.push(scene);
    }
    const customIds = sequence?.filter(stage => !['city', 'area', 'site'].includes(stage)) ?? [];
    if (customIds.length) {
      const custom = await client.query(
        "SELECT id FROM sections WHERE project_id = $1 AND kind = 'Custom' AND angle_of IS NULL AND id = ANY($2::uuid[])",
        [project, customIds]);
      if (custom.rowCount !== customIds.length || scenes.slice(0, 2).some(scene => scene && customIds.includes(scene.id))) {
        await client.query('ROLLBACK');
        return reply.code(400).send({ message: 'Choose custom scenes from this project. City and area maps already have their own entries.' });
      }
    }
    const visitorIntro = { cityId: scenes[0]?.id ?? null, areaId: scenes[1]?.id ?? null, start, ...(sequence ? { sequence } : {}) };
    await client.query('UPDATE projects SET visitor_intro = $2::jsonb WHERE id = $1', [project, JSON.stringify(visitorIntro)]);
    await client.query('COMMIT');
    return { visitorIntro, scenes: scenes.filter(Boolean) };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});
app.put('/api/projects/:project/logo', async (req, reply) => {
  const { project } = projectParams.parse(req.params);
  const bytes = req.body;
  const mime = Buffer.isBuffer(bytes) ? identifyImage(bytes) : null;
  if (!mime || !Buffer.isBuffer(bytes) || mime !== req.headers['content-type']) {
    return reply.code(415).send({ message: 'Choose a PNG, JPEG, or WebP logo.' });
  }
  if (bytes.length > 2 * 1024 * 1024) return reply.code(413).send({ message: 'The logo must be 2 MiB or smaller.' });
  const logoId = randomUUID();
  const client = await pool.connect();
  let oldLogo: string | null = null;
  let stored = false;
  try {
    await client.query('BEGIN');
    const { rows: [record] } = await client.query<{ logo_id: string | null }>(
      'SELECT logo_id FROM projects WHERE id = $1 FOR UPDATE', [project]);
    if (!record) {
      await client.query('ROLLBACK');
      return reply.code(404).send(missing);
    }
    oldLogo = record.logo_id;
    await media.put(logoId, bytes);
    stored = true;
    await client.query('INSERT INTO media (id, mime, filename) VALUES ($1, $2, $3)', [logoId, mime, uploadFilename(req.headers['x-upload-filename'])]);
    await client.query('UPDATE projects SET logo_id = $2 WHERE id = $1', [project, logoId]);
    if (oldLogo) await client.query('DELETE FROM media WHERE id = $1', [oldLogo]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    if (stored) await media.remove(logoId).catch(cleanup => req.log.warn(cleanup));
    throw error;
  } finally {
    client.release();
  }
  if (oldLogo) await media.remove(oldLogo).catch(error => req.log.warn(error));
  return { logoId };
});
app.delete('/api/projects/:project', async (req, reply) => {
  const { project } = projectParams.parse(req.params);
  const client = await pool.connect();
  let mediaIds: string[] = [];
  try {
    await client.query('BEGIN');
    const { rows: [record] } = await client.query<{ logo_id: string | null; visitor_gallery: VisitorGallery }>(
      'SELECT logo_id, visitor_gallery FROM projects WHERE id = $1 FOR UPDATE', [project]);
    if (!record) {
      await client.query('ROLLBACK');
      return reply.code(404).send(missing);
    }
    const { rows: sections } = await client.query<{ image_id: string | null; unit_plan_id: string | null; video_id: string | null }>(
      'SELECT image_id, unit_plan_id, video_id FROM sections WHERE project_id = $1 ORDER BY id FOR UPDATE', [project]);
    await client.query('DELETE FROM hotspots WHERE project_id = $1', [project]);
    await client.query('DELETE FROM projects WHERE id = $1', [project]);
    const images = sections.flatMap(section => [section.image_id, section.unit_plan_id, section.video_id].filter(Boolean));
    if (record.logo_id) images.push(record.logo_id);
    for (const item of record.visitor_gallery.entries) if (item.kind === 'image') images.push(item.imageId);
    if (images.length) {
      const { rows } = await client.query<{ id: string }>(
        'DELETE FROM media WHERE id = ANY($1::uuid[]) AND NOT EXISTS ' +
        '(SELECT 1 FROM sections WHERE image_id = media.id OR unit_plan_id = media.id OR video_id = media.id) RETURNING id', [images]);
      mediaIds = rows.map(row => row.id);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  for (const imageId of mediaIds) {
    await media.remove(imageId).catch(error => {
      if (error.code !== 'ENOENT') req.log.warn({ err: error, imageId }, 'Could not remove deleted project image');
    });
  }
  await deleteProjectTours(project).catch(error => req.log.warn(error));
  return reply.code(204).send();
});

app.post('/api/projects/:project/sections', async (req, reply) => {
  const { project } = projectParams.parse(req.params);
  const { name, angleOf } = nameInput.extend({ angleOf: id.nullable().default(null) }).parse(req.body);
  const result = await pool.query(
    'INSERT INTO sections (id, project_id, name, angle_of) SELECT $1, id, $3, $4 FROM projects WHERE id = $2 ' +
    'AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM sections WHERE project_id = $2 AND id = $4 AND angle_of IS NULL)) RETURNING ' + sectionColumns,
    [randomUUID(), project, name, angleOf]);
  return result.rowCount ? reply.code(201).send(result.rows[0]) : reply.code(404).send(missing);
});
app.post('/api/projects/:project/structure', async (req, reply) => {
  const { project } = projectParams.parse(req.params);
  const { towers } = z.object({ towers: structureInput }).strict().parse(req.body);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lock = await client.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [project]);
    const { rows: [overview] } = await client.query("SELECT id FROM sections WHERE project_id = $1 AND kind = 'Overview'", [project]);
    const structured = await client.query("SELECT 1 FROM sections WHERE project_id = $1 AND kind = 'Tower' LIMIT 1", [project]);
    if (!lock.rowCount || !overview || structured.rowCount || !await generateStructure(client, project, overview.id, towers)) {
      await client.query('ROLLBACK');
      return reply.code(409).send({ message: 'Structure already exists or a selected scene is unavailable.' });
    }
    const { rows: sections } = await client.query('SELECT ' + sectionColumns +
      ' FROM sections WHERE project_id = $1 ORDER BY (kind = \'Overview\') DESC, created_at, id', [project]);
    await client.query('COMMIT');
    return { sections };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

const towerRoute = '/api/projects/:project/towers';
app.post(towerRoute, async (req, reply) => {
  const { project } = projectParams.parse(req.params);
  const towers = structureInput.parse([req.body]);
  const [tower] = towers;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const lock = await client.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [project]);
    const { rows: [overview] } = await client.query("SELECT id FROM sections WHERE project_id = $1 AND kind = 'Overview'", [project]);
    if (!lock.rowCount || !overview) {
      await client.query('ROLLBACK');
      return reply.code(404).send(missing);
    }
    const { rows: [counts] } = await client.query(
      "SELECT count(*) FILTER (WHERE kind IN ('Tower', 'Floor', 'Unit')) AS structure, " +
      "count(*) FILTER (WHERE kind = 'Tower') AS towers, " +
      "count(*) FILTER (WHERE kind = 'Tower' AND lower(name) = lower($2)) AS duplicate FROM sections WHERE project_id = $1",
      [project, tower.name]);
    const newCount = 1 + tower.floors.reduce((total, floor) => total + 1 + floor.flats, 0);
    if (Number(counts.duplicate) || Number(counts.towers) >= 20 || Number(counts.structure) + newCount > 6000) {
      await client.query('ROLLBACK');
      return reply.code(409).send({ message: Number(counts.duplicate) ? 'A tower already uses this name.' : 'The project has reached its tower or structure limit.' });
    }
    if (!await generateStructure(client, project, overview.id, towers)) {
      await client.query('ROLLBACK');
      return reply.code(409).send({ message: 'A selected scene is unavailable.' });
    }
    const { rows: sections } = await client.query('SELECT ' + sectionColumns +
      " FROM sections WHERE project_id = $1 ORDER BY (kind = 'Overview') DESC, created_at, id", [project]);
    await client.query('COMMIT');
    return reply.code(201).send({ sections });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

app.delete(towerRoute + '/:tower', async (req, reply) => {
  const { project, tower } = projectParams.extend({ tower: id }).parse(req.params);
  const client = await pool.connect();
  let removed: string[] = [];
  let mediaIds: string[] = [];
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [project]);
    const { rows: sections } = await client.query<{ id: string; image_id: string | null; unit_plan_id: string | null; video_id: string | null }>(
      "WITH RECURSIVE subtree(id) AS (" +
      "SELECT id FROM sections WHERE project_id = $1 AND id = $2 AND kind = 'Tower' UNION " +
      "SELECT child.id FROM sections child JOIN subtree ON child.parent_id = subtree.id OR child.angle_of = subtree.id WHERE child.project_id = $1) " +
      "SELECT id, image_id, unit_plan_id, video_id FROM sections WHERE id IN (SELECT id FROM subtree) ORDER BY id FOR UPDATE",
      [project, tower]);
    removed = sections.map(scene => scene.id);
    if (!removed.length) {
      await client.query('ROLLBACK');
      return reply.code(404).send(missing);
    }
    await client.query(
      "WITH linked AS (SELECT id FROM hotspots WHERE project_id = $1 AND (section_id = ANY($2::uuid[]) OR target_id = ANY($2::uuid[]))) " +
      "DELETE FROM hotspots WHERE project_id = $1 AND (id IN (SELECT id FROM linked) OR tower_id IN (SELECT id FROM linked))",
      [project, removed]);
    await client.query('DELETE FROM sections WHERE project_id = $1 AND id = ANY($2::uuid[])', [project, removed]);
    const images = sections.flatMap(scene => [scene.image_id, scene.unit_plan_id, scene.video_id].filter(Boolean));
    if (images.length) {
      const { rows } = await client.query<{ id: string }>(
        'DELETE FROM media WHERE id = ANY($1::uuid[]) AND NOT EXISTS ' +
        '(SELECT 1 FROM sections WHERE image_id = media.id OR unit_plan_id = media.id OR video_id = media.id) RETURNING id', [images]);
      mediaIds = rows.map(row => row.id);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  for (const imageId of mediaIds) {
    await media.remove(imageId).catch(error => {
      if (error.code !== 'ENOENT') req.log.warn({ err: error, imageId }, 'Could not remove deleted tower image');
    });
  }
  return { removed };
});

const sectionRoute = '/api/projects/:project/sections/:section';
app.put(sectionRoute + '/name', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const { name } = nameInput.parse(req.body);
  const { rows: [scene] } = await pool.query(
    "UPDATE sections SET name = $3 WHERE project_id = $1 AND id = $2 AND kind = 'Custom' AND angle_of IS NULL RETURNING " + sectionColumns,
    [project, section, name]);
  return scene ?? reply.code(404).send(missing);
});
app.put(sectionRoute + '/floor-plan-size', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const { floorPlanSize } = z.object({ floorPlanSize: z.number().int().min(50).max(100) }).strict().parse(req.body);
  const { rows: [floor] } = await pool.query(
    'UPDATE sections SET floor_plan_size = $3 WHERE project_id = $1 AND id = $2 AND kind = \'Floor\' RETURNING floor_plan_size AS "floorPlanSize"',
    [project, section, floorPlanSize]);
  return floor ?? reply.code(404).send(missing);
});
app.put(sectionRoute + '/north', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const { northAngle, step, linked } = z.object({
    northAngle: z.number().int().min(0).max(359).nullable(),
    step: z.number().int().min(-359).max(359).optional(),
    linked: z.boolean().default(false),
  }).strict().parse(req.body);
  if (step !== undefined && northAngle === null) return reply.code(400).send({ message: 'Set north on the first view before generating angles.' });
  const { rows } = await pool.query(
    "WITH base AS (SELECT id, kind, image_id FROM sections WHERE project_id = $1 AND id = $2 " +
    "AND ($4::integer IS NULL OR (kind = 'Tower' AND angle_of IS NULL))), " +
    "views AS (SELECT id, 0 AS position FROM base UNION ALL " +
    "SELECT angle.id, row_number() OVER (ORDER BY angle.created_at, angle.id)::int FROM sections angle JOIN base ON angle.angle_of = base.id " +
    "WHERE angle.project_id = $1 AND $4::integer IS NOT NULL AND angle.image_id IS NOT NULL UNION ALL " +
    "SELECT linked.id, 0 FROM sections linked JOIN base ON linked.image_id = base.image_id AND linked.kind = base.kind " +
    "WHERE $5::boolean AND $4::integer IS NULL AND linked.project_id = $1 AND linked.id <> base.id " +
    "AND base.kind IN ('Floor', 'Unit')) " +
    'UPDATE sections scene SET north_angle = CASE WHEN views.position = 0 THEN $3::integer ' +
    'ELSE mod(mod($3::integer + views.position * $4::integer, 360) + 360, 360) END ' +
    'FROM views WHERE scene.project_id = $1 AND scene.id = views.id AND (views.position = 0 OR scene.north_angle IS NULL) ' +
    'RETURNING scene.id, scene.north_angle AS "northAngle"', [project, section, northAngle, step ?? null, linked]);
  return rows.length ? rows : reply.code(404).send(missing);
});
app.put(sectionRoute + '/tour', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const { tourUrl } = tourLinkInput.parse(req.body);
  const { rows: [record] } = await pool.query(
    'UPDATE sections SET tour_url = $3 WHERE project_id = $1 AND id = $2 RETURNING ' + sectionColumns,
    [project, section, tourUrl]);
  return record ?? reply.code(404).send(missing);
});
app.post(sectionRoute + '/floors', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const { initialStatus, ...floor } = newFloorInput.parse(req.body);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT id FROM projects WHERE id = $1 FOR UPDATE', [project]);
    const tower = await client.query("SELECT id FROM sections WHERE project_id = $1 AND id = $2 AND kind = 'Tower'", [project, section]);
    if (!tower.rowCount) {
      await client.query('ROLLBACK');
      return reply.code(404).send(missing);
    }
    const { rows: [counts] } = await client.query(
      "SELECT count(*) AS project, count(*) FILTER (WHERE kind = 'Floor' AND parent_id = $2) AS tower, " +
      "count(*) FILTER (WHERE kind = 'Floor' AND parent_id = $2 AND scene_number = $3) AS duplicate " +
      'FROM sections WHERE project_id = $1', [project, section, floor.number]);
    if (Number(counts.duplicate) || Number(counts.tower) >= 100 || Number(counts.project) + floor.flats > 6000) {
      await client.query('ROLLBACK');
      return reply.code(409).send({ message: 'That level number is already used, or this project has reached its floor limit.' });
    }
    const { rows } = await writeStructure(client, project, floorRecords(section, { ...floor, existingSectionId: null }, initialStatus));
    await client.query('COMMIT');
    return reply.code(201).send(rows);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});
app.put(sectionRoute + '/tower-details', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const details = towerDetailsInput.parse(req.body);
  const { rows: [tower] } = await pool.query(
    "UPDATE sections SET tower_details = $3 WHERE project_id = $1 AND id = $2 AND kind = 'Tower' RETURNING " + sectionColumns,
    [project, section, JSON.stringify(details)]);
  return tower ?? reply.code(404).send(missing);
});
app.put(sectionRoute + '/inventory-preset', async (req) => {
  const { project, section } = sectionParams.parse(req.params);
  const { status } = z.object({ status: z.enum(statuses).exclude(['Unspecified']) }).strict().parse(req.body);
  const { rows } = await pool.query(
    "UPDATE sections SET inventory_status = $3 WHERE project_id = $1 AND kind = 'Unit' AND inventory_status = 'Unspecified' " +
    "AND parent_id IN (SELECT id FROM sections WHERE project_id = $1 AND kind = 'Floor' AND (id = $2 OR parent_id = $2)) " +
    'RETURNING ' + sectionColumns, [project, section, status]);
  return rows;
});
app.put(sectionRoute + '/floor-inventory', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const { status } = z.object({ status: z.enum(statuses) }).strict().parse(req.body);
  const { rows } = await pool.query(
    "UPDATE sections SET inventory_status = $3 WHERE project_id = $1 AND kind = 'Unit' AND parent_id IN " +
    "(SELECT id FROM sections WHERE project_id = $1 AND id = $2 AND kind = 'Floor') RETURNING " + sectionColumns,
    [project, section, status]);
  return rows.length ? rows : reply.code(404).send({ message: 'This floor has no flat records to update.' });
});
app.put(sectionRoute + '/apartment-type', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const { apartmentType } = z.object({ apartmentType: z.string().trim().max(50) }).strict().parse(req.body);
  const { rows: [record] } = await pool.query(
    "UPDATE sections SET apartment_type = $3 WHERE project_id = $1 AND id = $2 AND kind = 'Unit' RETURNING " + sectionColumns,
    [project, section, apartmentType]);
  return record ?? reply.code(404).send(missing);
});
app.put(sectionRoute + '/apartment-size', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const { apartmentSizeSqFt } = z.object({ apartmentSizeSqFt: z.number().positive().max(1000000).nullable() }).strict().parse(req.body);
  const { rows: [record] } = await pool.query(
    "UPDATE sections SET apartment_size_sqft = $3 WHERE project_id = $1 AND id = $2 AND kind = 'Unit' RETURNING " + sectionColumns,
    [project, section, apartmentSizeSqFt]);
  return record ?? reply.code(404).send(missing);
});

async function projectHasInventoryStatus(project: string, status: string) {
  if ((statuses as readonly string[]).includes(status)) return true;
  const { rows: [record] } = await pool.query('SELECT inventory_palette ? $2 AS defined FROM projects WHERE id = $1', [project, status]);
  return Boolean(record?.defined);
}

app.put('/api/projects/:project/inventory', async (req, reply) => {
  const { project } = projectParams.parse(req.params);
  const { apartments, status, apartmentType, apartmentSizeSqFt, apartmentPrice } = z.object({
    apartments: z.array(id).min(1).max(6000).refine(ids => new Set(ids).size === ids.length),
    status: inventoryStatusInput.optional(),
    apartmentType: z.string().trim().max(50).optional(),
    apartmentSizeSqFt: z.number().positive().max(1000000).nullable().optional(),
    apartmentPrice: apartmentPriceInput.nullable().optional(),
  }).strict().refine(input =>
    input.status !== undefined || input.apartmentType !== undefined || input.apartmentSizeSqFt !== undefined || input.apartmentPrice !== undefined,
    'Choose at least one field to apply.').parse(req.body);
  if (status !== undefined && !await projectHasInventoryStatus(project, status)) {
    return reply.code(400).send({ message: 'Choose a status from this project’s inventory colors.' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      "UPDATE sections SET inventory_status = COALESCE($3, inventory_status), apartment_type = COALESCE($4, apartment_type), " +
      "apartment_size_sqft = CASE WHEN $5::boolean THEN $6 ELSE apartment_size_sqft END, " +
      "apartment_price = CASE WHEN $7::boolean THEN $8::jsonb ELSE apartment_price END " +
      "WHERE project_id = $1 AND kind = 'Unit' AND id = ANY($2::uuid[]) RETURNING " + sectionColumns,
      [project, apartments, status ?? null, apartmentType ?? null, apartmentSizeSqFt !== undefined, apartmentSizeSqFt ?? null,
        apartmentPrice !== undefined, apartmentPrice ? JSON.stringify(apartmentPrice) : null]);
    if (rows.length !== apartments.length) {
      await client.query('ROLLBACK');
      return reply.code(400).send({ message: 'Every selected apartment must belong to this project.' });
    }
    await client.query('COMMIT');
    return rows;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

app.put(sectionRoute + '/inventory', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const { status } = z.object({ status: inventoryStatusInput }).strict().parse(req.body);
  if (!await projectHasInventoryStatus(project, status)) return reply.code(400).send({ message: 'Choose a status from this project’s inventory colors.' });
  const { rows: [flat] } = await pool.query(
    "UPDATE sections SET inventory_status = $3 WHERE project_id = $1 AND id = $2 AND kind = 'Unit' RETURNING " + sectionColumns,
    [project, section, status]);
  return flat ?? reply.code(404).send(missing);
});
app.post(sectionRoute + '/reuse-apartment-image', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const { apartments, replaceExisting } = z.object({
    apartments: z.array(id).min(1).max(6000), replaceExisting: z.boolean().default(false),
  }).strict().parse(req.body);
  if (apartments.includes(section) || new Set(apartments).size !== apartments.length) {
    return reply.code(400).send({ message: 'Choose different apartments to receive this image.' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{ id: string; tower_id: string; image_id: string | null; north_angle: number | null }>(
      "SELECT unit.id, floor.parent_id AS tower_id, unit.image_id, unit.north_angle FROM sections unit " +
      "JOIN sections floor ON floor.id = unit.parent_id AND floor.project_id = $1 AND floor.kind = 'Floor' " +
      "WHERE unit.project_id = $1 AND unit.kind = 'Unit' AND unit.id = ANY($2::uuid[]) ORDER BY unit.id FOR UPDATE OF unit",
      [project, [section, ...apartments]]);
    const source = rows.find(row => row.id === section);
    if (!source?.image_id || !source.tower_id || rows.length !== apartments.length + 1 ||
      rows.some(row => row.tower_id !== source.tower_id || (row.image_id && row.image_id !== source.image_id && !replaceExisting))) {
      await client.query('ROLLBACK');
      return reply.code(409).send({ message: 'Choose apartments in the same tower and enable replacement for units that already have renders.' });
    }
    const { rows: apartmentImages } = await client.query(
      'UPDATE sections SET image_id = $1, north_angle = CASE WHEN image_id IS DISTINCT FROM $1 THEN $4 ELSE COALESCE($4, north_angle) END ' +
      'WHERE project_id = $2 AND id = ANY($3::uuid[]) RETURNING id, north_angle AS "northAngle"',
      [source.image_id, project, apartments, source.north_angle]);
    await client.query('COMMIT');
    return { imageId: source.image_id, apartments, northAngle: source.north_angle, apartmentImages };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

app.put('/api/projects/:project/block-form', async (req, reply) => {
  const { project } = projectParams.parse(req.params);
  const form = blockFormInput.parse(req.body);
  const { rowCount } = await pool.query('UPDATE projects SET block_form = $2 WHERE id = $1', [project, form]);
  return rowCount ? form : reply.code(404).send(missing);
});

app.put(sectionRoute + '/block-form', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const form = unitBlockFormInput.parse(req.body);
  const { rowCount } = await pool.query(
    "UPDATE sections SET block_form = $3 WHERE project_id = $1 AND id = $2 AND kind = 'Unit'", [project, section, form]);
  return rowCount ? form : reply.code(404).send(missing);
});

app.post('/api/viewer/projects/:project/apartments/:section/requests', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const input = z.object({
    firstName: label, lastName: label, email: z.string().trim().max(254).email(),
    phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,24}$/).refine(value => {
      const digits = value.replace(/\D/g, '').length;
      return digits >= 7 && digits <= 15;
    }, 'Enter a valid phone number.'),
    channelPartner: z.string().trim().max(100),
    message: z.string().trim().max(1000).default(""),
    salesReferral: z.uuid().optional(),
    requestBlock: z.boolean().default(false),
  }).strict().parse(req.body);
  const { rows: [sales] } = await pool.query<{ code: string; name: string }>(
    "SELECT u.referral_code AS code, u.display_name AS name FROM studio_users u JOIN project_members m ON m.user_id=u.id " +
    "WHERE m.project_id=$1 AND u.enabled AND u.role='sales' AND " +
    "(($2::uuid IS NOT NULL AND u.id=$2) OR ($2 IS NULL AND u.referral_code=$3))",
    [project, req.studioUser?.role === 'sales' ? req.studioUser.id : null, input.salesReferral ?? null]);
  if (input.requestBlock && (req.studioUser?.role !== 'sales' || !sales)) {
    return reply.code(403).send({ message: 'Only assigned sales staff can submit block requests.' });
  }
  const { rows: [result] } = await pool.query<{ available: boolean; requestId: string | null }>(
    "WITH available AS (SELECT id FROM sections WHERE project_id = $1 AND id = $2 AND kind = 'Unit' " +
    "AND inventory_status = 'Available' FOR UPDATE), inserted AS (" +
    "INSERT INTO apartment_requests (id, project_id, apartment_id, first_name, last_name, email, phone, channel_partner, message, sales_code, sales_name, review_status) " +
    "SELECT $3, $1, id, $4, $5, $6, $7, $8, $9, $10, $11, $12 FROM available ON CONFLICT DO NOTHING RETURNING id) " +
    "SELECT EXISTS (SELECT 1 FROM available) AS available, (SELECT id FROM inserted) AS \"requestId\"",
    [project, section, randomUUID(), input.firstName, input.lastName, input.email.toLowerCase(), input.phone, input.channelPartner, input.message, sales?.code ?? null, sales?.name ?? null, input.requestBlock ? 'pending' : 'enquiry']);
  if (!result.available) return reply.code(409).send({ message: 'This apartment is no longer available for a request.' });
  return reply.code(result.requestId ? 201 : 200).send({ received: true, requestId: result.requestId });
});

app.get('/api/projects/:project/apartment-requests', async (req, reply) => {
  const { project } = projectParams.parse(req.params);
  const { source, q, reviewStatus } = z.object({
    source: z.enum(['sales', 'partner', 'direct']).optional(),
    q: z.string().trim().max(100).default(''),
    reviewStatus: z.enum(['enquiry', 'pending', 'approved', 'rejected']).optional(),
  }).strict().parse(req.query);
  const { rows } = await pool.query(
    'SELECT request.id, request.created_at AS "createdAt", request.first_name AS "firstName", ' +
    'request.last_name AS "lastName", request.email, request.phone, request.message, request.channel_partner AS "channelPartner", request.sales_code AS "salesCode", request.sales_name AS "salesName", ' +
    'request.review_status AS "reviewStatus", request.reviewed_at AS "reviewedAt", request.reviewed_by AS "reviewedBy", ' +
    'unit.name AS apartment, floor.name AS floor, tower.name AS tower FROM apartment_requests request ' +
    'JOIN sections unit ON unit.id = request.apartment_id JOIN sections floor ON floor.id = unit.parent_id ' +
    'JOIN sections tower ON tower.id = floor.parent_id WHERE request.project_id = $1 AND ($2::uuid IS NULL OR request.sales_code=$2) ' +
    "AND ($3::text IS NULL OR ($3='sales' AND request.sales_code IS NOT NULL) " +
    "OR ($3='partner' AND trim(COALESCE(request.channel_partner,'')) <> '') " +
    "OR ($3='direct' AND request.sales_code IS NULL AND trim(COALESCE(request.channel_partner,'')) = '')) " +
    "AND ($4='' OR strpos(lower(concat_ws(' ', request.id, request.sales_name, request.sales_code, request.channel_partner)),lower($4)) > 0) " +
    'AND ($5::text IS NULL OR request.review_status=$5) ORDER BY request.created_at DESC, request.id DESC LIMIT 200',
    [project, req.studioUser?.role === 'sales' ? req.studioUser.referralCode : null, source ?? null, q, reviewStatus ?? null]);
  return reply.header('Cache-Control', 'no-store').send(rows);
});

app.put('/api/projects/:project/apartment-requests/:request/decision', async (req, reply) => {
  const { project, request } = projectParams.extend({ request: id }).parse(req.params);
  if (req.studioUser?.role !== 'admin') return reply.code(403).send({ message: 'Admin access required.' });
  const { decision } = z.object({ decision: z.enum(['approved', 'rejected']) }).strict().parse(req.body);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Lock the apartment first so all competing decisions for that unit serialize.
    const { rows: [unit] } = await client.query(
      'SELECT unit.id, unit.inventory_status FROM sections unit JOIN apartment_requests r ON r.apartment_id=unit.id ' +
      'WHERE r.id=$1 AND r.project_id=$2 AND unit.project_id=$2 FOR UPDATE OF unit', [request, project]);
    if (!unit) { await client.query('ROLLBACK'); return reply.code(404).send(missing); }
    const { rows: [lead] } = await client.query(
      'SELECT review_status FROM apartment_requests WHERE id=$1 AND project_id=$2 FOR UPDATE', [request, project]);
    if (lead?.review_status !== 'pending') {
      await client.query('ROLLBACK');
      return reply.code(409).send({ message: 'This request has already been reviewed or is an enquiry.' });
    }
    if (decision === 'approved' && unit.inventory_status !== 'Available') {
      await client.query('ROLLBACK');
      return reply.code(409).send({ message: 'This apartment is no longer available. Reject the request or check inventory.' });
    }
    await client.query(
      'UPDATE apartment_requests SET review_status=$2, reviewed_at=now(), reviewed_by=$3 WHERE id=$1',
      [request, decision, req.studioUser.name]);
    if (decision === 'approved') {
      await client.query("UPDATE sections SET inventory_status='Blocked' WHERE id=$1", [unit.id]);
      await client.query(
        "UPDATE apartment_requests SET review_status='rejected', reviewed_at=now(), reviewed_by=$3 " +
        "WHERE project_id=$1 AND apartment_id=$2 AND review_status='pending'",
        [project, unit.id, req.studioUser.name]);
    }
    await client.query('COMMIT');
    return { decision, apartmentId: unit.id };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
});

app.post(sectionRoute + '/reuse-tower-layout', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const { towers, replaceExisting } = z.object({
    towers: z.array(id).min(1).max(19), replaceExisting: z.boolean().default(false),
  }).strict().parse(req.body);
  if (towers.includes(section) || new Set(towers).size !== towers.length) {
    return reply.code(400).send({ message: 'Choose different towers to receive this layout.' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: records } = await client.query<Section>(
      "SELECT " + sectionColumns + " FROM sections WHERE project_id = $1 AND kind IN ('Tower', 'Floor', 'Unit') ORDER BY id FOR UPDATE",
      [project]);
    const key = towerLayoutKey(records, section);
    const towerIds = new Set(records.filter(item => item.kind === 'Tower').map(item => item.id));
    if (!key || !towerIds.has(section) || towers.some(tower => !towerIds.has(tower) || towerLayoutKey(records, tower) !== key)) {
      await client.query('ROLLBACK');
      return reply.code(409).send({ message: 'Select towers with the same floor numbers and apartment slots as the source.' });
    }
    const children = new Map<string, Section[]>();
    for (const record of records) {
      if (!record.parentId) continue;
      const siblings = children.get(record.parentId) ?? [];
      siblings.push(record);
      children.set(record.parentId, siblings);
    }
    const pairs: { original: string; destination: string }[] = [];
    const replacedFloors: string[] = [];
    let skippedFloors = 0;
    for (const tower of towers) {
      for (const floor of children.get(tower) ?? []) {
        const original = children.get(section)!.find(item => item.number === floor.number)!;
        const differentPlan = Boolean(floor.imageId && floor.imageId !== original.imageId);
        if (differentPlan && (!replaceExisting || !original.imageId)) { skippedFloors++; continue; }
        if (differentPlan) replacedFloors.push(floor.id);
        pairs.push({ original: original.id, destination: floor.id });
        const sourceUnits = children.get(original.id) ?? [];
        for (const unit of children.get(floor.id) ?? []) {
          pairs.push({ original: sourceUnits.find(item => item.number === unit.number)!.id, destination: unit.id });
        }
      }
    }
    const mapping = "jsonb_to_recordset($2::jsonb) AS mapping(original uuid, destination uuid)";
    const pairData = JSON.stringify(pairs);
    if (replacedFloors.length) {
      await client.query(
        "DELETE FROM hotspots h USING sections unit WHERE h.project_id = $1 AND h.section_id = ANY($2::uuid[]) " +
        "AND h.kind = 'Unit' AND unit.id = h.target_id AND unit.parent_id = h.section_id AND unit.kind = 'Unit'",
        [project, replacedFloors]);
    }
    const { rows: sections } = await client.query<Section>(
      "WITH updated AS (UPDATE sections target SET " +
      "image_id = CASE WHEN $3 THEN COALESCE(source.image_id, target.image_id) ELSE COALESCE(target.image_id, source.image_id) END, " +
      "unit_plan_id = CASE WHEN $3 THEN COALESCE(source.unit_plan_id, target.unit_plan_id) ELSE COALESCE(target.unit_plan_id, source.unit_plan_id) END, " +
      "north_angle = CASE WHEN source.image_id IS NULL THEN target.north_angle " +
      "WHEN target.image_id = source.image_id THEN COALESCE(source.north_angle, target.north_angle) " +
      "WHEN $3 OR target.image_id IS NULL THEN source.north_angle ELSE target.north_angle END, " +
      "floor_plan_size = CASE WHEN $3 THEN COALESCE(source.floor_plan_size, target.floor_plan_size) ELSE COALESCE(target.floor_plan_size, source.floor_plan_size) END, " +
      "tour_url = COALESCE(target.tour_url, source.tour_url), " +
      "block_form = source.block_form || target.block_form || CASE WHEN $3 THEN " +
      "(SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) FROM jsonb_each(source.block_form) " +
      "WHERE key IN ('imageLayout', 'renderShare', 'imageStyle', 'showImageTourButton', 'imageTourButtonAlignment')) ELSE '{}'::jsonb END " +
      "FROM " + mapping + " JOIN sections source ON source.id = mapping.original " +
      "WHERE target.project_id = $1 AND target.id = mapping.destination RETURNING target.*) SELECT " + sectionColumns + " FROM updated",
      [project, pairData, replaceExisting]);
    const outlines = await client.query(
      "INSERT INTO hotspots (id, project_id, section_id, label, kind, points, polygons, target_id, color, polygon_colors, polygon_names, outline_style) " +
      "SELECT gen_random_uuid(), $1, target.parent_id, 'Apartment ' || target.name, 'Unit', h.points, h.polygons, target.id, h.color, h.polygon_colors, h.polygon_names, h.outline_style " +
      "FROM " + mapping + " JOIN sections source ON source.id = mapping.original JOIN sections target ON target.id = mapping.destination " +
      "JOIN hotspots h ON h.project_id = $1 AND h.kind = 'Unit' AND h.target_id = source.id AND h.section_id = source.parent_id " +
      "WHERE source.kind = 'Unit' AND NOT EXISTS (SELECT 1 FROM hotspots existing WHERE existing.project_id = $1 " +
      "AND existing.section_id = target.parent_id AND existing.kind = 'Unit' AND existing.target_id = target.id)",
      [project, pairData]);
    await client.query('COMMIT');
    return { sections, skippedFloors, outlineCount: outlines.rowCount ?? 0 };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

app.post(sectionRoute + '/reuse-floor-plan', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const { floors, copyOutlines, copyRenders, copyTours, copyBlockForms, refreshImages, replaceExisting, replaceUnitPlans } = z.object({
    floors: z.array(id).min(1).max(99), copyOutlines: z.boolean().default(false), copyRenders: z.boolean().default(false),
    copyTours: z.boolean().default(false), copyBlockForms: z.boolean().default(false), refreshImages: z.boolean().default(false), replaceExisting: z.boolean().default(false),
    replaceUnitPlans: z.boolean().optional(),
  }).strict().parse(req.body);
  if (floors.includes(section) || new Set(floors).size !== floors.length) {
    return reply.code(400).send({ message: 'Choose different floors to receive this plan.' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query<{ id: string; parent_id: string | null; image_id: string | null; north_angle: number | null; floor_plan_size: number | null }>(
      "SELECT id, parent_id, image_id, north_angle, floor_plan_size FROM sections WHERE project_id = $1 AND kind = 'Floor' " +
      "AND id = ANY($2::uuid[]) ORDER BY id FOR UPDATE", [project, [section, ...floors]]);
    const source = rows.find(row => row.id === section);
    if (!source?.parent_id || !source.image_id || rows.length !== floors.length + 1 ||
      rows.some(row => row.parent_id !== source.parent_id)) {
      await client.query('ROLLBACK');
      return reply.code(400).send({ message: 'Choose a floor with an image and target floors from the same tower.' });
    }
    const copyLayout = copyOutlines || copyRenders || copyTours || copyBlockForms;
    const replacedFloors = rows.filter(row => row.id !== section && row.image_id && row.image_id !== source.image_id).map(row => row.id);
    if (!replaceExisting && rows.some(row => row.id !== section && row.image_id && (!copyLayout || row.image_id !== source.image_id))) {
      await client.query('ROLLBACK');
      return reply.code(409).send({ message: 'A selected floor already has a plan image. Enable replacement to apply a different plan.' });
    }
    let outlineCount = 0;
    let apartmentImages: { id: string; imageId: string; northAngle: number | null }[] = [];
    if (copyLayout) {
      const { rows: units } = await client.query<{ parent_id: string; scene_number: number | null }>(
        "SELECT parent_id, scene_number FROM sections WHERE project_id = $1 AND kind = 'Unit' AND parent_id = ANY($2::uuid[]) ORDER BY id FOR UPDATE",
        [project, [section, ...floors]]);
      const slots = (floor: string) => units.filter(unit => unit.parent_id === floor).map(unit => unit.scene_number)
        .sort((a, b) => (a ?? 0) - (b ?? 0));
      const sourceSlots = slots(section);
      if (sourceSlots.includes(null) || new Set(sourceSlots).size !== sourceSlots.length ||
        floors.some(floor => JSON.stringify(slots(floor)) !== JSON.stringify(sourceSlots))) {
        await client.query('ROLLBACK');
        return reply.code(409).send({ message: 'Choose floors with the same apartment slots as the source floor.' });
      }
    }
    if (copyOutlines) {
      const linked = await client.query(
        "SELECT 1 FROM hotspots outline JOIN sections unit ON unit.id = outline.target_id " +
        "WHERE outline.project_id = $1 AND outline.section_id = $2 AND outline.kind = 'Unit' " +
        "AND unit.kind = 'Unit' AND unit.parent_id = $2 LIMIT 1", [project, section]);
      if (!linked.rowCount && !copyRenders && !copyTours && !copyBlockForms) {
        await client.query('ROLLBACK');
        return reply.code(409).send({ message: 'This source floor has no saved outlines linked to its own apartments. Open the floor where you drew the outlines and copy from there.' });
      }
      if (replacedFloors.length) {
        await client.query(
          "DELETE FROM hotspots WHERE project_id = $1 AND section_id = ANY($2::uuid[]) AND kind = 'Unit' " +
          "AND EXISTS (SELECT 1 FROM sections unit WHERE unit.id = hotspots.target_id AND unit.parent_id = hotspots.section_id AND unit.kind = 'Unit')",
          [project, replacedFloors]);
      }
      const copied = await client.query(
        "INSERT INTO hotspots (project_id, section_id, id, label, kind, points, polygons, target_id, outline_style, color, polygon_colors, polygon_names) " +
        "SELECT $1, target.parent_id, gen_random_uuid(), 'Apartment ' || target.name, 'Unit', outline.points, outline.polygons, target.id, outline.outline_style, outline.color, outline.polygon_colors, outline.polygon_names " +
        "FROM hotspots outline JOIN sections original ON original.id = outline.target_id " +
        "JOIN sections target ON target.project_id = $1 AND target.kind = 'Unit' AND target.parent_id = ANY($3::uuid[]) " +
        "AND target.scene_number = original.scene_number " +
        "WHERE outline.project_id = $1 AND outline.section_id = $2 AND outline.kind = 'Unit' " +
        "AND original.kind = 'Unit' AND original.parent_id = $2 " +
        "AND NOT EXISTS (SELECT 1 FROM hotspots existing WHERE existing.project_id = $1 " +
        "AND existing.section_id = target.parent_id AND existing.kind = 'Unit' AND existing.target_id = target.id)",
        [project, section, floors]);
      outlineCount = copied.rowCount ?? 0;

    }
    if (copyRenders) {
      const { rows: copiedImages } = await client.query<{ id: string; imageId: string; northAngle: number | null }>(
        "UPDATE sections target SET image_id = original.image_id, north_angle = CASE WHEN target.image_id IS DISTINCT FROM original.image_id THEN original.north_angle ELSE COALESCE(original.north_angle, target.north_angle) END FROM sections original " +
        "WHERE target.project_id = $1 AND target.kind = 'Unit' AND target.parent_id = ANY($3::uuid[]) " +
        "AND (target.image_id IS NULL OR ($4::boolean AND target.image_id IS DISTINCT FROM original.image_id) " +
        "OR (target.image_id = original.image_id AND original.north_angle IS NOT NULL AND target.north_angle IS DISTINCT FROM original.north_angle)) " +
        "AND original.project_id = $1 AND original.kind = 'Unit' " +
        "AND original.parent_id = $2 AND original.image_id IS NOT NULL AND original.scene_number = target.scene_number " +
        'RETURNING target.id, target.image_id AS "imageId", target.north_angle AS "northAngle"', [project, section, floors, refreshImages]);
      apartmentImages = copiedImages;
    }
    const apartmentTours = copyTours ? (await client.query<{ id: string; tourUrl: string }>(
      "UPDATE sections target SET tour_url = original.tour_url FROM sections original " +
      "WHERE target.project_id = $1 AND target.kind = 'Unit' AND target.parent_id = ANY($3::uuid[]) " +
      "AND target.tour_url IS NULL AND original.project_id = $1 AND original.kind = 'Unit' " +
      "AND original.parent_id = $2 AND original.tour_url IS NOT NULL AND original.scene_number = target.scene_number " +
      'RETURNING target.id, target.tour_url AS "tourUrl"', [project, section, floors])).rows : [];
    const apartmentImageSettings = ['imageLayout', 'renderShare', 'imageStyle', 'showImageTourButton', 'imageTourButtonAlignment'];
    const apartmentForms = copyBlockForms ? (await client.query(
      "UPDATE sections target SET block_form = original.block_form || CASE " +
      "WHEN original.unit_plan_id IS NOT NULL AND ($4::boolean OR target.unit_plan_id IS NULL) THEN target.block_form - $5::text[] " +
      "ELSE target.block_form END, " +
      "unit_plan_id = CASE WHEN $4::boolean THEN COALESCE(original.unit_plan_id, target.unit_plan_id) ELSE COALESCE(target.unit_plan_id, original.unit_plan_id) END FROM sections original " +
      "WHERE target.project_id = $1 AND target.kind = 'Unit' AND target.parent_id = ANY($3::uuid[]) " +
      "AND original.project_id = $1 AND original.kind = 'Unit' AND original.parent_id = $2 " +
      "AND original.scene_number = target.scene_number AND (original.block_form <> '{}'::jsonb OR original.unit_plan_id IS NOT NULL) " +
      'RETURNING target.id, target.block_form AS "blockForm", target.unit_plan_id AS "unitPlanId"',
      [project, section, floors, replaceUnitPlans ?? refreshImages, apartmentImageSettings])).rows : [];
    const { rows: floorSizes } = await client.query(
      'UPDATE sections SET image_id = $1, north_angle = CASE WHEN image_id IS DISTINCT FROM $1 THEN $4 ELSE COALESCE($4, north_angle) END, ' +
      'floor_plan_size = CASE WHEN $6::boolean THEN $5 ELSE COALESCE(floor_plan_size, $5) END ' +
      'WHERE project_id = $2 AND id = ANY($3::uuid[]) RETURNING id, floor_plan_size AS "floorPlanSize", north_angle AS "northAngle"',
      [source.image_id, project, floors, source.north_angle, source.floor_plan_size, refreshImages]);
    await client.query('COMMIT');
    return { imageId: source.image_id, northAngle: source.north_angle, floors, floorSizes, outlineCount, apartmentImages, apartmentTours, apartmentForms };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

app.put(sectionRoute + '/video-playback', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const { videoEnd } = z.object({ videoEnd: z.enum(['loop', 'stop', 'next']) }).strict().parse(req.body);
  const { rows: [result] } = await pool.query(
    "UPDATE sections SET video_end = $3 WHERE project_id = $1 AND id = $2 AND video_id IS NOT NULL " +
    'RETURNING video_end AS "videoEnd"', [project, section, videoEnd]);
  return result ?? reply.code(404).send({ message: 'Upload a video for this view first.' });
});

app.put(sectionRoute + '/:imageKind', { bodyLimit: videoLimit }, async (req, reply) => {
  const { project, section, imageKind } = sectionParams.extend({
    imageKind: z.enum(['image', 'unit-plan', 'video']),
  }).parse(req.params);
  const isPlan = imageKind === 'unit-plan';
  const isVideo = imageKind === 'video';
  const column = isVideo ? 'video_id' : isPlan ? 'unit_plan_id' : 'image_id';
  const bytes = req.body;
  const removing = (isPlan || isVideo) && bytes === undefined;
  const mime = Buffer.isBuffer(bytes) ? (isVideo ? identifyVideo(bytes) : identifyImage(bytes)) : null;
  if (Buffer.isBuffer(bytes) && bytes.length > (isVideo ? videoLimit : 20 * 1024 ** 2)) {
    return reply.code(413).send({ message: isVideo ? 'Videos must be 100 MiB or smaller.' : 'Images must be 20 MiB or smaller.' });
  }
  if (!removing && (!mime || !Buffer.isBuffer(bytes) || mime !== req.headers['content-type'])) {
    return reply.code(415).send({ message: isVideo ? 'Choose an MP4 or WebM video.' : 'Choose a PNG, JPEG, or WebP image.' });
  }
  const imageId = removing ? null : randomUUID();
  const client = await pool.connect();
  let oldId: string | null = null;
  let stored = false;
  let removedOldMedia = false;
  try {
    await client.query('BEGIN');
    const { rows: [record] } = await client.query('SELECT ' + column + ' AS image_id FROM sections WHERE project_id = $1 AND id = $2' +
      (isVideo ? " AND kind IN ('Overview', 'Custom') AND angle_of IS NULL" : isPlan ? " AND kind = 'Unit'" : '') + ' FOR UPDATE', [project, section]);
    if (!record) {
      await client.query('ROLLBACK');
      return reply.code(404).send(missing);
    }
    oldId = record.image_id;
    if (imageId && Buffer.isBuffer(bytes)) {
      await media.put(imageId, bytes);
      stored = true;
      await client.query('INSERT INTO media (id, mime, filename) VALUES ($1, $2, $3)', [imageId, mime, uploadFilename(req.headers['x-upload-filename'])]);
    }
    await client.query('UPDATE sections SET ' + column + ' = $1 WHERE id = $2', [imageId, section]);
    if (oldId) {
      await client.query('SELECT id FROM media WHERE id = $1 FOR UPDATE', [oldId]);
      const removed = await client.query('DELETE FROM media WHERE id = $1 AND NOT EXISTS ' +
        '(SELECT 1 FROM sections WHERE image_id = $1 OR unit_plan_id = $1 OR video_id = $1)', [oldId]);
      removedOldMedia = Boolean(removed.rowCount);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    if (stored && imageId) await media.remove(imageId).catch(cleanup => req.log.warn(cleanup));
    throw error;
  } finally {
    client.release();
  }
  if (oldId && removedOldMedia) await media.remove(oldId).catch(error => req.log.warn(error));
  return isVideo ? { videoId: imageId } : { imageId };
});
app.get('/api/media/:media/info', async (req, reply) => {
  const { media } = z.object({ media: id }).parse(req.params);
  const { rows: [record] } = await pool.query('SELECT filename FROM media WHERE id = $1', [media]);
  return record ?? reply.code(404).send(missing);
});

app.get('/api/media/:media/thumbnail', async (req, reply) => {
  const mediaId = z.object({ media: id }).parse(req.params).media;
  const { rowCount } = await pool.query(
    "SELECT 1 FROM projects p WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(p.visitor_gallery->'entries') item " +
    "WHERE item->>'imageId' = $1::uuid::text) LIMIT 1", [mediaId]);
  if (!rowCount) return reply.code(404).send(missing);
  const tag = '"gallery-thumb-1-' + mediaId + '"';
  reply.header('Cache-Control', 'private, no-cache').header('ETag', tag);
  if (req.headers['if-none-match'] === tag) return reply.code(304).send();
  try {
    return reply.type('image/webp').send(await galleryThumbnail(media, mediaId));
  } catch (error) {
    req.log.warn({ err: error, mediaId }, 'Could not generate gallery thumbnail');
    reply.removeHeader('ETag');
    return reply.code(422).send({ message: 'Thumbnail unavailable.' });
  }
});

app.get('/api/media/:media', async (req, reply) => {
  const mediaId = z.object({ media: id }).parse(req.params).media;
  const { rows: [record] } = await pool.query('SELECT mime FROM media WHERE id = $1', [mediaId]);
  if (!record) return reply.code(404).send(missing);
  reply.header('Cache-Control', 'private, max-age=0, must-revalidate');
  if (videoTypes.includes(record.mime)) {
    const size = await media.size(mediaId);
    reply.header('Accept-Ranges', 'bytes');
    if (req.headers.range) {
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
      const first = range?.[1] ? Number(range[1]) : undefined;
      const last = range?.[2] ? Number(range[2]) : undefined;
      if (!range || (first === undefined && last === undefined) ||
          (first !== undefined && !Number.isSafeInteger(first)) || (last !== undefined && !Number.isSafeInteger(last))) {
        return reply.code(416).header('Content-Range', 'bytes */' + size).send();
      }
      const start = first ?? Math.max(0, size - (last ?? 0));
      const end = first !== undefined && last !== undefined ? Math.min(size - 1, last) : size - 1;
      if (start >= size || start > end) {
        return reply.code(416).header('Content-Range', 'bytes */' + size).send();
      }
      return reply.code(206).type(record.mime).header('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
        .header('Content-Length', end - start + 1).send(media.open(mediaId, { start, end }));
    }
    reply.header('Content-Length', size);
  } else {
    const tag = '"image-' + mediaId + '"';
    reply.header('ETag', tag);
    if (req.headers['if-none-match'] === tag) return reply.code(304).send();
  }
  return reply.type(record.mime).send(media.open(mediaId));
});
app.get(sectionRoute + '/hotspots', async (req) => {
  const { project, section } = sectionParams.parse(req.params);
  return (await pool.query('SELECT ' + hotspotColumns + ' FROM hotspots WHERE project_id = $1 AND section_id = $2 ORDER BY created_at, id',
    [project, section])).rows;
});
app.post(sectionRoute + '/floor-outlines', async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const face = z.array(point).min(3).max(256).refine(points => new Set(points.map(p => p.join(','))).size >= 3);
  const { tower, rows, extend, replace, style } = z.object({
    tower: id,
    style: outlineStyleInput.default({}),
    extend: z.boolean().default(false),
    replace: z.boolean().default(false),
    rows: z.array(z.object({ floor: id, points: face, polygons: z.array(face).max(31).default([]) })).min(1).max(100)
      .refine(rows => new Set(rows.map(row => row.floor)).size === rows.length),
  }).strict().refine(input => !(input.extend && input.replace)).parse(req.body);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const scene = await client.query(
      "SELECT scene.id FROM sections scene WHERE scene.project_id = $1 AND scene.id = $2 " +
      "AND (scene.kind = 'Overview' OR scene.id = $3 OR scene.angle_of = $3 OR EXISTS " +
      "(SELECT 1 FROM sections overview WHERE overview.id = scene.angle_of AND overview.project_id = $1 " +
      "AND overview.kind = 'Overview')) FOR UPDATE OF scene",
      [project, section, tower]);
    const floors = await client.query(
      "SELECT id FROM sections WHERE project_id = $1 AND parent_id = $2 AND kind = 'Floor' AND id = ANY($3::uuid[])",
      [project, tower, rows.map(row => row.floor)]);
    if (!scene.rowCount || floors.rowCount !== rows.length) {
      await client.query('ROLLBACK');
      return reply.code(400).send({ message: 'Choose floors from the same tower and project.' });
    }
    const updates = [];
    if (extend || replace) {
      for (const row of rows) {
        const { rows: [outline] } = await client.query(
          "SELECT id, points, polygons, polygon_colors, polygon_names FROM hotspots WHERE project_id = $1 AND section_id = $2 AND kind = 'Floor' " +
          "AND target_id = $3 ORDER BY created_at, id LIMIT 1 FOR UPDATE", [project, section, row.floor]);
        if (!outline) continue;
        if (replace) {
          const limit = row.polygons.length + 1;
          const { rows: [updated] } = await client.query(
            'UPDATE hotspots SET points = $2, polygons = $3, polygon_colors = $4, polygon_names = $5, outline_style = outline_style || $6::jsonb WHERE id = $1 RETURNING ' + hotspotColumns,
            [outline.id, JSON.stringify(row.points), JSON.stringify(row.polygons),
              JSON.stringify(outline.polygon_colors.slice(0, limit)), JSON.stringify(outline.polygon_names.slice(0, limit)), style]);
          updates.push(updated);
          continue;
        }
        const existing = [outline.points, ...outline.polygons].map(points => JSON.stringify(points));
        const additions = [row.points, ...row.polygons].filter(points => !existing.includes(JSON.stringify(points)));
        if (!additions.length) continue;
        if (outline.polygons.length + additions.length > 31) {
          await client.query('ROLLBACK');
          return reply.code(409).send({ message: 'A floor already has too many shapes. Remove an unused shape and try again.' });
        }
        const { rows: [updated] } = await client.query(
          'UPDATE hotspots SET polygons = polygons || $2::jsonb, outline_style = outline_style || $3::jsonb WHERE id = $1 RETURNING ' + hotspotColumns,
          [outline.id, JSON.stringify(additions), style]);
        updates.push(updated);
      }
    }
    const { rows: created } = await client.query(
      "INSERT INTO hotspots (project_id, section_id, id, label, kind, points, target_id, polygons, outline_style) " +
      "SELECT $1, $2, r.id, floor.name, 'Floor', r.points, floor.id, r.polygons, $4::jsonb " +
      "FROM jsonb_to_recordset($3::jsonb) AS r(id uuid, floor_id uuid, points jsonb, polygons jsonb) JOIN sections floor ON floor.id = r.floor_id " +
      "WHERE NOT EXISTS (SELECT 1 FROM hotspots WHERE section_id = $2 AND kind = 'Floor' AND target_id = floor.id) " +
      "RETURNING " + hotspotColumns,
      [project, section, JSON.stringify(rows.map(row => ({ id: randomUUID(), floor_id: row.floor, points: row.points, polygons: row.polygons }))), style]);
    await client.query('COMMIT');
    return reply.code(201).send([...updates, ...created]);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});
app.post(sectionRoute + '/apartment-outlines', { bodyLimit: 20 * 1024 * 1024 }, async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const geometry = z.array(point).min(3).max(256).refine(points => new Set(points.map(p => p.join(','))).size >= 3);
  const batch = z.object({
    floor: id,
    style: outlineStyleInput.default({}),
    outlines: z.array(z.object({ apartment: id, points: geometry, polygons: z.array(geometry).max(31) }))
      .min(1).max(30).refine(rows => new Set(rows.map(row => row.apartment)).size === rows.length),
  }).strict();
  const body = z.union([
    batch.extend({ replace: z.boolean().default(false) }),
    z.object({ batches: z.array(batch).min(1).max(100)
      .refine(items => new Set(items.map(item => item.floor)).size === items.length), replace: z.boolean().default(false) }).strict(),
  ]).parse(req.body);
  const batches = 'batches' in body ? body.batches : [body];
  const { replace } = body;
  const outlines = batches.flatMap(({ floor, outlines, style }) => outlines.map(outline => ({ ...outline, floor, style })));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [scene] } = await client.query<{ root: string; kind: string }>(
      "SELECT COALESCE(scene.angle_of, scene.id) AS root, COALESCE(base.kind, scene.kind) AS kind " +
      "FROM sections scene LEFT JOIN sections base ON base.id = scene.angle_of AND base.project_id = $1 " +
      "WHERE scene.project_id = $1 AND scene.id = $2 FOR UPDATE OF scene",
      [project, section]);
    const apartments = scene && ['Tower', 'Overview'].includes(scene.kind) && await client.query<{ tower_id: string }>(
      "SELECT tower.id AS tower_id FROM jsonb_to_recordset($3::jsonb) AS requested(apartment uuid, floor uuid) " +
      "JOIN sections unit ON unit.id = requested.apartment AND unit.kind = 'Unit' AND unit.parent_id = requested.floor " +
      "JOIN sections floor ON floor.id = requested.floor AND floor.kind = 'Floor' AND floor.project_id = $1 " +
      "JOIN sections tower ON tower.id = floor.parent_id AND tower.kind = 'Tower' AND tower.project_id = $1 " +
      "WHERE unit.project_id = $1 AND (tower.id = $2 OR ($4 = 'Overview' AND tower.parent_id = $2))",
      [project, scene.root, JSON.stringify(outlines.map(({ apartment, floor }) => ({ apartment, floor }))), scene.kind]);
    if (!apartments || apartments.rowCount !== outlines.length || new Set(apartments.rows.map(row => row.tower_id)).size !== 1) {
      await client.query('ROLLBACK');
      return reply.code(400).send({ message: 'Choose apartments from a floor belonging to this tower.' });
    }
    const updated = [];
    if (replace) {
      for (const shape of outlines) {
        const { rows: [existing] } = await client.query(
          "SELECT id, polygon_colors, polygon_names FROM hotspots WHERE project_id = $1 AND section_id = $2 AND kind = 'Unit' AND target_id = $3 " +
          'ORDER BY created_at, id LIMIT 1 FOR UPDATE', [project, section, shape.apartment]);
        if (!existing) continue;
        const size = shape.polygons.length + 1;
        const { rows: [record] } = await client.query(
          'UPDATE hotspots SET points = $2, polygons = $3, polygon_colors = $4, polygon_names = $5, outline_style = outline_style || $6::jsonb WHERE id = $1 RETURNING ' + hotspotColumns,
          [existing.id, JSON.stringify(shape.points), JSON.stringify(shape.polygons),
            JSON.stringify(existing.polygon_colors.slice(0, size)), JSON.stringify(existing.polygon_names.slice(0, size)), shape.style]);
        updated.push(record);
      }
    }
    const { rows } = await client.query(
      "INSERT INTO hotspots (project_id, section_id, id, label, kind, points, target_id, polygons, outline_style) " +
      "SELECT $1, $2, r.id, 'Apartment ' || unit.name, 'Unit', r.points, unit.id, r.polygons, r.style " +
      "FROM jsonb_to_recordset($3::jsonb) AS r(id uuid, apartment uuid, points jsonb, polygons jsonb, style jsonb) JOIN sections unit ON unit.id = r.apartment " +
      "WHERE NOT EXISTS (SELECT 1 FROM hotspots WHERE section_id = $2 AND kind = 'Unit' AND target_id = unit.id) RETURNING " + hotspotColumns,
      [project, section, JSON.stringify(outlines.map(row => ({ id: randomUUID(), ...row })))]);
    await client.query('COMMIT');
    return reply.code(201).send([...updated, ...rows]);
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

function writeHotspot(db: pg.Pool | pg.PoolClient, project: string, section: string, hotspot: string, input: z.output<typeof hotspotInput>) {
  const markerImage = input.mapDetails?.markerImage;
  for (const photo of [...mapPhotos(input.mapDetails), ...(markerImage ? [markerImage] : [])]) {
    const [type, base64] = photo.split(';base64,');
    if (!base64 || identifyImage(Buffer.from(base64, 'base64')) !== type.slice(5)) {
      throw Object.assign(new Error('Choose a PNG, JPEG, or WebP hotspot image.'), { statusCode: 415 });
    }
  }
  return db.query(
    'INSERT INTO hotspots (project_id, section_id, id, label, kind, points, target_id, polygons, color, status, tower_id, polygon_colors, polygon_names, map_details, outline_style) ' +
    'SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15 FROM sections WHERE project_id = $1 AND id = $2 ' +
    'AND ($7::uuid IS NULL OR EXISTS (SELECT 1 FROM sections WHERE project_id = $1 AND id = $7 AND id <> $2)) ' +
    'AND ($11::uuid IS NULL OR ($5 = \'Floor\' AND EXISTS (SELECT 1 FROM hotspots WHERE project_id = $1 AND section_id = $2 AND id = $11 AND kind = \'Tower\' AND id <> $3))) ' +
    'ON CONFLICT (id) DO UPDATE SET label = EXCLUDED.label, kind = EXCLUDED.kind, points = EXCLUDED.points, target_id = EXCLUDED.target_id, ' +
    'polygons = EXCLUDED.polygons, color = EXCLUDED.color, status = EXCLUDED.status, tower_id = EXCLUDED.tower_id, polygon_colors = EXCLUDED.polygon_colors, polygon_names = EXCLUDED.polygon_names, map_details = EXCLUDED.map_details, outline_style = EXCLUDED.outline_style ' +
    'WHERE hotspots.project_id = $1 AND hotspots.section_id = $2 RETURNING ' + hotspotColumns,
    [project, section, hotspot, input.label, input.kind, JSON.stringify(input.points), input.targetId,
      JSON.stringify(input.polygons), input.color, input.status, input.towerId, JSON.stringify(input.polygonColors), JSON.stringify(input.polygonNames), input.mapDetails ? JSON.stringify(input.mapDetails) : null, input.outlineStyle ?? {}]);
}

app.put(sectionRoute + '/hotspots/:hotspot', { bodyLimit: 2 * 1024 * 1024 }, async (req, reply) => {
  const { project, section, hotspot } = hotspotParams.parse(req.params);
  const result = await writeHotspot(pool, project, section, hotspot, hotspotInput.parse(req.body));
  return result.rowCount ? result.rows[0] : reply.code(404).send(missing);
});

app.put(sectionRoute + '/hotspots/changes', { bodyLimit: 20 * 1024 * 1024 }, async (req, reply) => {
  const { project, section } = sectionParams.parse(req.params);
  const { changes } = z.object({
    changes: z.array(z.object({ id, value: hotspotInput.nullable() })).min(1).max(6000)
      .refine(items => new Set(items.map(item => item.id)).size === items.length),
  }).strict().parse(req.body);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const scene = await client.query('SELECT id FROM sections WHERE project_id = $1 AND id = $2 FOR UPDATE', [project, section]);
    if (!scene.rowCount) {
      await client.query('ROLLBACK');
      return reply.code(404).send(missing);
    }
    const removes = changes.filter(item => !item.value).map(item => item.id);
    if (removes.length) await client.query(
      'DELETE FROM hotspots WHERE project_id = $1 AND section_id = $2 AND id = ANY($3::uuid[])', [project, section, removes]);
    const writes = changes.filter(item => item.value).sort((a, b) => Number(b.value?.kind === 'Tower') - Number(a.value?.kind === 'Tower'));
    for (const item of writes) {
      if (!item.value || (await writeHotspot(client, project, section, item.id, item.value)).rowCount) continue;
      await client.query('ROLLBACK');
      return reply.code(409).send({ message: 'An outline links to a record that is no longer available.' });
    }
    const { rows } = await client.query('SELECT ' + hotspotColumns +
      ' FROM hotspots WHERE project_id = $1 AND section_id = $2 ORDER BY created_at, id', [project, section]);
    await client.query('COMMIT');
    return rows;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

app.delete(sectionRoute + '/hotspots/:hotspot', async (req, reply) => {
  const { project, section, hotspot } = hotspotParams.parse(req.params);
  const result = await pool.query('DELETE FROM hotspots WHERE project_id = $1 AND section_id = $2 AND id = $3', [project, section, hotspot]);
  return result.rowCount ? reply.code(204).send() : reply.code(404).send(missing);
});

if (process.argv.includes('--serve')) {
  await app.register(fastifyStatic, { root: resolve(process.env.STUDIO_DIST ?? 'dist'), setHeaders(response) {
    response.header('Content-Security-Policy', "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; img-src 'self' data: https://i.ytimg.com; frame-src 'self' https://www.youtube-nocookie.com; style-src 'self' 'unsafe-inline'");
  } });
}
try {
  await pool.query(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
  for (const table of ['projects', 'sections']) {
    await pool.query("UPDATE " + table + " SET tour_url = replace(tour_url, 'http://localhost:', 'http://127.0.0.1:') " +
      "WHERE tour_url ~ '^http://localhost:(4311|4321)/[0-9a-f-]{36}/[0-9a-f-]{36}/'");
  }
  await registerTours(app, pool);
  registerBackups(app, pool, media);
  await app.listen({ host: '127.0.0.1', port: studioPort });
} catch (error) {
  app.log.error(error);
  await app.close();
  process.exitCode = 1;
}

