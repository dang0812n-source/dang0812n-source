import { createReadStream } from 'node:fs';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const profileDir = fileURLToPath(new URL('.', import.meta.url));
const rootDir = resolve(profileDir, '..');
const port = Number(process.env.PORT ?? 4173);
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8'
};

const server = createServer((request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    response.writeHead(400).end('Bad request');
    return;
  }

  const relativePath = pathname === '/' ? '/profile/preview.html' : pathname;
  const filePath = resolve(rootDir, `.${relativePath}`);
  if (filePath !== rootDir && !filePath.startsWith(`${rootDir}${sep}`)) {
    response.writeHead(403).end('Forbidden');
    return;
  }

  response.setHeader('Content-Type', contentTypes[extname(filePath)] ?? 'application/octet-stream');
  const stream = createReadStream(filePath);
  stream.on('error', (error) => {
    response.writeHead(error.code === 'ENOENT' ? 404 : 500).end('Preview file unavailable');
  });
  stream.pipe(response);
});

server.listen(port, '127.0.0.1', () => {
  console.log(`Profile card preview: http://localhost:${port}/profile/preview.html`);
});
