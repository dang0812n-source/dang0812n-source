import { createReadStream } from 'node:fs';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const profileDir = fileURLToPath(new URL('.', import.meta.url));
const rootDir = resolve(profileDir, '..');
const port = Number(process.env.PORT ?? 4173);
const types = { '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml; charset=utf-8' };

createServer((request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    response.writeHead(400).end('Bad request');
    return;
  }
  const relative = pathname === '/' ? '/profile/preview.html' : pathname;
  const file = resolve(rootDir, `.${relative}`);
  if (file !== rootDir && !file.startsWith(`${rootDir}${sep}`)) {
    response.writeHead(403).end('Forbidden');
    return;
  }
  response.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
  const stream = createReadStream(file);
  stream.on('error', (error) => response.writeHead(error.code === 'ENOENT' ? 404 : 500).end('Preview unavailable'));
  stream.pipe(response);
}).listen(port, '127.0.0.1', () => {
  console.log(`Profile card preview: http://localhost:${port}/profile/preview.html`);
});
