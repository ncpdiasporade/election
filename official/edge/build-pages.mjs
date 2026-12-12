import { copyFile, cp, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { securityHeaders } from '../server/api.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const edge = fileURLToPath(new URL('./', import.meta.url));
const output = join(edge, '.pages-output');
await mkdir(output, { recursive: true });
for (const name of ['index.html', 'portal.mjs', 'portal.css', 'hub.mjs', 'official-election.mjs', 'live', 'practice']) {
  await cp(join(root, name), join(output, name), {
    recursive: true,
    filter: path => !/\.(?:test\.mjs|md)$/.test(path),
  });
}
await cp(join(root, 'official', 'public'), join(output, 'official'), { recursive: true });
await copyFile(join(edge, 'pages.mjs'), join(output, '_worker.js'));
await writeFile(join(output, '_routes.json'), JSON.stringify({
  version: 1, include: ['/api/*', '/official-election.mjs', '/healthz'], exclude: [],
}));
await writeFile(join(output, '_headers'), '/*\n' + Object.entries(securityHeaders(true))
  .map(([name, value]) => `  ${name}: ${value}`).join('\n') + '\n');
