import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { z } from 'zod';
import type { Hotspot, ProjectDetail, Section } from '../shared/model.ts';
import { hotspotColumns, sectionColumns } from './records.ts';

const projectParams = z.object({ project: z.uuid() });
const sceneParams = projectParams.extend({ section: z.uuid() });

export function registerViewer(app: FastifyInstance, pool: pg.Pool) {
  app.get('/api/viewer/projects/:project', async (req, reply) => {
    const { project } = projectParams.parse(req.params);
    const { rows: [manifest] } = await pool.query<ProjectDetail>(
      'SELECT p.id, p.name, p.tour_url AS "tourUrl", p.logo_id AS "logoId", p.visitor_intro AS "visitorIntro", p.visitor_gallery AS "visitorGallery", p.block_form AS "blockForm", p.inventory_palette AS "inventoryPalette", p.appearance, p.map_library AS "mapLibrary", COALESCE((' +
      'SELECT jsonb_agg(to_jsonb(scene) - \'created_at\' ORDER BY (scene.kind = \'Overview\') DESC, scene.created_at, scene.id) ' +
      'FROM (SELECT ' + sectionColumns + ', created_at FROM sections WHERE project_id = p.id) scene), \'[]\') AS sections ' +
      'FROM projects p WHERE p.id = $1', [project]);
    if (!manifest) return reply.code(404).send({ message: 'Project not found.' });
    return reply.header('Cache-Control', 'no-store').send(manifest);
  });

  app.get('/api/viewer/projects/:project/inventory', async req => {
    const { project } = projectParams.parse(req.params);
    const { rows } = await pool.query<Pick<Section, 'id' | 'inventoryStatus'>>(
      `SELECT id, inventory_status AS "inventoryStatus" FROM sections WHERE project_id = $1 AND kind = 'Unit'`, [project]);
    return rows;
  });

  app.get('/api/viewer/projects/:project/scenes/:section', async (req, reply) => {
    const { project, section } = sceneParams.parse(req.params);
    const { rows: [scene] } = await pool.query<{ hotspots: Hotspot[] }>(
      'SELECT COALESCE((SELECT jsonb_agg(to_jsonb(outline) - \'created_at\' ORDER BY outline.created_at, outline.id) ' +
      'FROM (SELECT ' + hotspotColumns + ', created_at FROM hotspots WHERE project_id = $1 AND section_id = $2) outline), \'[]\') AS hotspots ' +
      'FROM sections WHERE project_id = $1 AND id = $2', [project, section]);
    if (!scene) return reply.code(404).send({ message: 'Scene not found in this project.' });
    return reply.header('Cache-Control', 'no-store').send(scene);
  });
}
