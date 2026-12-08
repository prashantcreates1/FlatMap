import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomBytes } from 'node:crypto';
import pg from 'pg';

const bin = process.env.POSTGRES_BIN ?? 'C:/Program Files/PostgreSQL/19/bin';
const port = Number(process.env.STUDIO_DB_PORT ?? 55432);
const data = resolve('.local/postgres');
const passwordFile = resolve('.local/bootstrap-password');
const run = (program, args, quiet = false) => {
  const result = spawnSync(join(bin, program + (process.platform === 'win32' ? '.exe' : '')), args,
    { stdio: quiet ? 'ignore' : 'inherit' });
  if (result.error) throw result.error;
  return result.status;
};

mkdirSync('.local', { recursive: true });
if (!existsSync('.env')) {
  const password = randomBytes(24).toString('hex');
  writeFileSync('.env', [
    'DATABASE_URL=postgresql://dm_app:' + password + '@127.0.0.1:' + port + '/dm_hashtag',
    'POSTGRES_BOOTSTRAP_PASSWORD=' + randomBytes(24).toString('hex'),
    '',
  ].join('\n'), { flag: 'wx', mode: 0o600 });
}
process.loadEnvFile();
const url = new URL(process.env.DATABASE_URL);
const bootstrap = process.env.POSTGRES_BOOTSTRAP_PASSWORD;
if (url.hostname !== '127.0.0.1' || url.port !== String(port) || url.username !== 'dm_app' ||
    url.pathname !== '/dm_hashtag' || !/^[a-f0-9]{48}$/.test(url.password) || !/^[a-f0-9]{48}$/.test(bootstrap ?? '')) {
  throw new Error('This setup script requires the generated loopback database settings in .env.');
}

if (!existsSync(join(data, 'PG_VERSION'))) {
  writeFileSync(passwordFile, bootstrap, { flag: 'wx', mode: 0o600 });
  try {
    if (run('initdb', ['-D', data, '-U', 'dm_admin', '--auth=scram-sha-256', '--encoding=UTF8',
      '--pwfile=' + passwordFile]) !== 0) throw new Error('PostgreSQL initialization failed.');
  } finally {
    unlinkSync(passwordFile);
  }
}

if (run('pg_ctl', ['status', '-D', data], true) !== 0 &&
    run('pg_ctl', ['start', '-D', data, '-l', resolve('.local/postgres.log'), '-o',
      '-h 127.0.0.1 -p ' + port, '-w']) !== 0) throw new Error('PostgreSQL did not start.');

const admin = new pg.Client({ host: '127.0.0.1', port, user: 'dm_admin', password: bootstrap, database: 'postgres' });
await admin.connect();
try {
  if (!(await admin.query("SELECT 1 FROM pg_roles WHERE rolname = 'dm_app'")).rowCount) {
    await admin.query("CREATE ROLE dm_app LOGIN PASSWORD '" + url.password + "'");
  }
  if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname = 'dm_hashtag'")).rowCount) {
    await admin.query('CREATE DATABASE dm_hashtag OWNER dm_app');
  }
} finally {
  await admin.end();
}
const app = new pg.Client({ connectionString: url.href });
await app.connect();
await app.end();
console.log('Project database is ready on 127.0.0.1:' + port);

