import type { FastifyInstance, FastifyRequest } from 'fastify';
import type pg from 'pg';
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { z } from 'zod';

type Role = 'admin' | 'editor' | 'sales';
export type StudioUser = { id: string; username: string; name: string; role: Role; referralCode: string; enabled: boolean };
declare module 'fastify' {
  interface FastifyRequest { studioUser: StudioUser | null }
}
const columns = 'id, username, display_name AS name, role, referral_code AS "referralCode", enabled';
const derive = promisify(scrypt);
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const cookieName = 'studio_session';
const username = z.string().trim().toLowerCase().regex(/^[a-z0-9_.@+-]{3,100}$/);
const password = z.string().min(12).max(128);
const accountInput = z.object({ username, name: z.string().trim().min(1).max(100), password }).strict();

async function encodePassword(secret: string) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await derive(secret, salt, 64) as Buffer).toString('hex');
}

async function matchesPassword(secret: string, encoded?: string) {
  const [salt, expected] = encoded?.split(':') ?? ['0'.repeat(32), '0'.repeat(128)];
  const actual = await derive(secret, salt, 64) as Buffer;
  const stored = Buffer.from(expected ?? '', 'hex');
  return stored.length === actual.length && timingSafeEqual(actual, stored) && Boolean(encoded);
}

export async function requestUser(pool: pg.Pool, request: FastifyRequest) {
  const token = request.headers.cookie?.match(/(?:^|;\s*)studio_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  if (!token) return null;
  const { rows: [user] } = await pool.query<StudioUser>(
    'SELECT u.id, u.username, u.display_name AS name, u.role, u.referral_code AS "referralCode", u.enabled ' +
    'FROM studio_sessions s JOIN studio_users u ON u.id = s.user_id WHERE token_hash = $1 AND expires_at > now() AND u.enabled',
    [hashToken(token)]);
  return user ?? null;
}

export async function projectAccess(pool: pg.Pool, user: StudioUser | null, project: string, allowPublic: boolean) {
  const result = await pool.query(
    'SELECT 1 FROM projects p WHERE p.id = $1 AND (($2 AND p.published) OR $3 OR EXISTS ' +
    '(SELECT 1 FROM project_members m WHERE m.project_id = p.id AND m.user_id = $4))',
    [project, allowPublic, user?.role === 'admin', user?.id ?? null]);
  return Boolean(result.rowCount);
}

export function registerAuth(app: FastifyInstance, pool: pg.Pool) {
  app.decorateRequest('studioUser', null);
  const attempts = new Map<string, { count: number; expires: number }>();
  const attemptWindow = 15 * 60_000;
  let nextCleanup = 0;
  function limited(key: string, max: number) {
    const now = Date.now();
    if (now >= nextCleanup) {
      for (const [id, entry] of attempts) if (entry.expires <= now) attempts.delete(id);
      nextCleanup = now + 60_000;
    }
    const entry = attempts.get(key);
    if (entry && entry.expires > now) {
      if (entry.count >= max) return true;
      entry.count++;
      return false;
    }
    if (!entry && attempts.size >= 4096) return true;
    attempts.set(key, { count: 1, expires: now + attemptWindow });
    return false;
  }

  app.addHook('onRequest', async (req, reply) => {
    const route = req.routeOptions.url ?? '';
    if (!route.startsWith('/api/') || route === '/api/health' ||
        ['/api/auth/session', '/api/auth/login', '/api/auth/bootstrap', '/api/auth/logout'].includes(route)) return;
    const user = req.studioUser = await requestUser(pool, req);
    const routeParams = req.params as { project?: string; media?: string } | undefined;
    const project = routeParams?.project;
    if (route.startsWith('/api/viewer/projects/')) {
      if (!project || !z.uuid().safeParse(project).success || !await projectAccess(pool, user, project, true))
        return reply.code(404).send({ message: 'Tour unavailable.' });
      if (req.method === 'POST' && limited('lead:' + req.ip + ':' + project, 30))
        return reply.code(429).send({ message: 'Too many enquiries. Try again later.' });
      return;
    }
    if (route.startsWith('/api/media/')) {
      const media = routeParams?.media;
      if (!media || !z.uuid().safeParse(media).success) return reply.code(404).send();
      const { rowCount } = await pool.query(
        'SELECT 1 FROM projects p WHERE (p.logo_id = $1 OR EXISTS (SELECT 1 FROM sections s WHERE s.project_id=p.id ' +
        'AND $1 IN (s.image_id,s.unit_plan_id,s.video_id)) OR EXISTS (SELECT 1 FROM jsonb_array_elements(p.visitor_gallery->\'entries\') item ' +
        "WHERE item->>'imageId' = $1::uuid::text)) AND (p.published OR $2 OR EXISTS " +
        '(SELECT 1 FROM project_members m WHERE m.project_id=p.id AND m.user_id=$3)) LIMIT 1',
        [media, user?.role === 'admin', user?.id ?? null]);
      if (!rowCount) return reply.code(404).send();
      return;
    }
    if (!user) return reply.code(401).send({ message: 'Sign in to continue.' });
    if (route.startsWith('/api/auth/')) return;
    if (project && (!z.uuid().safeParse(project).success || !await projectAccess(pool, user, project, false)))
      return reply.code(404).send({ message: 'Project unavailable.' });
    if (user.role === 'admin') return;
    if (route.startsWith('/api/admin/') || route === '/api/project-backups' || route.endsWith('/backup') ||
        route.endsWith('/decision') || (route === '/api/projects/:project' && req.method === 'DELETE'))
      return reply.code(403).send({ message: 'Admin access required.' });
    if (user.role === 'editor' && !route.endsWith('/apartment-requests')) return;
    if (user.role === 'sales' && (
        req.method === 'GET' && ['/api/projects', '/api/projects/:project', '/api/projects/:project/apartment-requests'].includes(route))) return;
    return reply.code(403).send({ message: 'This account does not have access to that action.' });
  });

  const secureCookie = process.env.STUDIO_SECURE_COOKIES === '1' ? '; Secure' : '';

  async function startSession(user: StudioUser, reply: import('fastify').FastifyReply, expectedHash?: string) {
    const token = randomBytes(32).toString('hex');
    await pool.query('DELETE FROM studio_sessions WHERE expires_at <= now()');
    const { rowCount } = await pool.query(
      "INSERT INTO studio_sessions SELECT $1, id, now() + interval '8 hours' FROM studio_users " +
      'WHERE id=$2 AND enabled AND ($3::text IS NULL OR password_hash=$3) FOR UPDATE',
      [hashToken(token), user.id, expectedHash ?? null]);
    if (!rowCount) return reply.code(401).send({ message: 'Sign in again with your current credentials.' });
    return reply.header('Cache-Control', 'no-store')
      .header('Set-Cookie', cookieName + '=' + token + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800' +
        secureCookie).send({ user });
  }

  async function changeAccount(user: string, field: 'enabled' | 'password_hash', value: boolean | string, expectedHash?: string) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updated = await client.query(
        'UPDATE studio_users SET ' + field + '=$2 WHERE id=$1 AND ($3::text IS NULL OR password_hash=$3)',
        [user, value, expectedHash ?? null]);
      if (updated.rowCount && (field === 'password_hash' || value === false)) {
        await client.query('DELETE FROM studio_sessions WHERE user_id=$1', [user]);
      }
      await client.query('COMMIT');
      return Boolean(updated.rowCount);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  }

  app.get('/api/auth/session', async (req, reply) => {
    const users = await pool.query('SELECT 1 FROM studio_users LIMIT 1');
    return reply.header('Cache-Control', 'no-store').send({ user: await requestUser(pool, req), setup: !users.rowCount });
  });

  app.post('/api/auth/bootstrap', async (req, reply) => {
    const input = accountInput.parse(req.body);
    if (limited('bootstrap:' + req.ip, 8)) return reply.code(429).send({ message: 'Try again later.' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('LOCK TABLE studio_users IN EXCLUSIVE MODE');
      if ((await client.query('SELECT 1 FROM studio_users LIMIT 1')).rowCount) {
        await client.query('ROLLBACK');
        return reply.code(409).send({ message: 'The administrator is already configured.' });
      }
      const { rows: [user] } = await client.query<StudioUser>(
        "INSERT INTO studio_users (id,username,display_name,password_hash,role,referral_code) VALUES ($1,$2,$3,$4,'admin',$5) RETURNING " + columns,
        [randomUUID(), input.username, input.name, await encodePassword(input.password), randomUUID()]);
      await client.query('COMMIT');
      return startSession(user, reply);
    } catch (error) { await client.query('ROLLBACK'); throw error; }
    finally { client.release(); }
  });

  app.post('/api/auth/login', async (req, reply) => {
    const input = z.object({ username, password: z.string().max(128) }).strict().parse(req.body);
    if (limited('login:' + req.ip, 25)) return reply.code(429).send({ message: 'Too many sign-in attempts. Try again later.' });
    const { rows: [row] } = await pool.query<StudioUser & { password_hash: string }>('SELECT ' + columns +
      ', password_hash FROM studio_users WHERE username = $1 AND enabled', [input.username]);
    if (!await matchesPassword(input.password, row?.password_hash) || !row) return reply.code(401).send({ message: 'Invalid username or password.' });
    const { password_hash, ...user } = row;
    return startSession(user, reply, password_hash);
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.headers.cookie?.match(/(?:^|;\s*)studio_session=([a-f0-9]{64})(?:;|$)/)?.[1];
    if (token) await pool.query('DELETE FROM studio_sessions WHERE token_hash = $1', [hashToken(token)]);
    return reply.header('Set-Cookie', cookieName + '=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0' + secureCookie).code(204).send();
  });

  app.put('/api/auth/password', async (req, reply) => {
    const user = req.studioUser!;
    const input = z.object({ currentPassword: z.string().max(128), newPassword: password }).strict().parse(req.body);
    if (limited('password:' + user.id, 10)) return reply.code(429).send({ message: 'Too many password attempts. Try again later.' });
    const { rows: [record] } = await pool.query('SELECT password_hash FROM studio_users WHERE id=$1 AND enabled', [user.id]);
    if (!await matchesPassword(input.currentPassword, record?.password_hash)) {
      return reply.code(400).send({ message: 'The current password did not match.' });
    }
    if (!await changeAccount(user.id, 'password_hash', await encodePassword(input.newPassword), record.password_hash)) {
      return reply.code(409).send({ message: 'The account changed. Sign in again before retrying.' });
    }
    return reply.code(204).send();
  });

  app.get('/api/admin/users', async (req, reply) => {
    const { q, role, status, project, page } = z.object({
      q: z.string().trim().max(100).default(''), role: z.enum(['admin', 'editor', 'sales']).optional(),
      status: z.enum(['active', 'disabled']).optional(), project: z.uuid().optional(),
      page: z.coerce.number().int().min(1).max(100000).default(1),
    }).strict().parse(req.query);
    const pageSize = 20;
    const { rows: [result] } = await pool.query(
      'WITH filtered AS MATERIALIZED (SELECT ' + columns + ' FROM studio_users u WHERE ' +
      '($1 = \'\' OR strpos(lower(u.display_name),lower($1)) > 0 OR strpos(lower(u.username),lower($1)) > 0 OR strpos(u.referral_code::text,lower($1)) > 0) ' +
      'AND ($2::text IS NULL OR u.role=$2) AND ($3::boolean IS NULL OR u.enabled=$3) ' +
      'AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM project_members m WHERE m.user_id=u.id AND m.project_id=$4))), ' +
      'paged AS (SELECT *, ARRAY(SELECT m.project_id FROM project_members m WHERE m.user_id=filtered.id) AS projects ' +
      'FROM filtered ORDER BY lower(name), id LIMIT $5 OFFSET $6) ' +
      'SELECT (SELECT count(*)::int FROM filtered) AS total, ' +
      "COALESCE((SELECT jsonb_agg(paged ORDER BY lower(name), id) FROM paged),'[]') AS members",
      [q, role ?? null, status ? status === 'active' : null, project ?? null, pageSize, (page - 1) * pageSize]);
    return reply.header('Cache-Control', 'no-store').send({ ...result, pageSize });
  });
  app.post('/api/admin/users', async (req, reply) => {
    const input = accountInput.extend({ role: z.enum(['admin', 'editor', 'sales']) }).parse(req.body);
    const { rows: [created] } = await pool.query(
      'INSERT INTO studio_users (id,username,display_name,password_hash,role,referral_code) VALUES ($1,$2,$3,$4,$5,$6) ' +
      'ON CONFLICT (username) DO NOTHING RETURNING ' + columns,
      [randomUUID(), input.username, input.name, await encodePassword(input.password), input.role, randomUUID()]);
    return created ? { ...created, projects: [] } : reply.code(409).send({ message: 'Username already exists.' });
  });
  app.put('/api/admin/users/:user/projects', async (req, reply) => {
    const { user } = z.object({ user: z.uuid() }).parse(req.params);
    const { project, assigned } = z.object({ project: z.uuid(), assigned: z.boolean() }).strict().parse(req.body);
    if (assigned) {
      const { rowCount } = await pool.query(
        "INSERT INTO project_members SELECT p.id, u.id FROM projects p CROSS JOIN studio_users u WHERE p.id=$1 AND u.id=$2 AND u.role<>'admin' ON CONFLICT DO NOTHING", [project, user]);
      if (!rowCount && !await pool.query('SELECT 1 FROM project_members WHERE project_id=$1 AND user_id=$2', [project, user]).then(result => result.rowCount))
        return reply.code(404).send({ message: 'Project or team member unavailable.' });
    } else await pool.query('DELETE FROM project_members WHERE project_id=$1 AND user_id=$2', [project, user]);
    return { assigned };
  });

  app.put('/api/admin/users/:user/enabled', async (req, reply) => {
    const { user } = z.object({ user: z.uuid() }).parse(req.params);
    const { enabled } = z.object({ enabled: z.boolean() }).strict().parse(req.body);
    if (user === req.studioUser?.id) return reply.code(409).send({ message: 'You cannot disable your own account.' });
    if (!await changeAccount(user, 'enabled', enabled)) return reply.code(404).send({ message: 'Account unavailable.' });
    return { enabled };
  });

  app.put('/api/admin/users/:user/password', async (req, reply) => {
    const { user } = z.object({ user: z.uuid() }).parse(req.params);
    const input = z.object({ password }).strict().parse(req.body);
    if (user === req.studioUser?.id) return reply.code(409).send({ message: 'Use a different administrator to reset this password.' });
    if (!await changeAccount(user, 'password_hash', await encodePassword(input.password))) {
      return reply.code(404).send({ message: 'Account unavailable.' });
    }
    return reply.code(204).send();
  });
}
