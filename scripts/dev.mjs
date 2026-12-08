import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';

if (!existsSync('.env')) {
  console.error('Run npm run db:setup first.');
  process.exit(1);
}

const api = spawn(process.execPath, ['--watch', '--env-file=.env', 'server/index.ts'], { stdio: 'inherit' });
const web = spawn(process.execPath, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit' });
for (const child of [api, web]) {
  child.on('exit', code => {
    api.kill();
    web.kill();
    process.exit(code ?? 0);
  });
}
process.on('SIGINT', () => {
  api.kill();
  web.kill();
});

