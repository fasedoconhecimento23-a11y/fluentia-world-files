#!/usr/bin/env node
// Servidor estatico minimo para a demo web offline (sem dependencias).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 3010);
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

const server = http.createServer((request, response) => {
  const urlPath = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  let relative = urlPath === '/' ? '/demo-web/index.html' : urlPath;
  if (relative.endsWith('/')) relative += 'index.html';
  const filePath = path.resolve(ROOT, `.${relative}`);
  if (!filePath.startsWith(ROOT + path.sep)) {
    response.writeHead(403);
    response.end('403');
    return;
  }
  fs.readFile(filePath, (error, data) => {
    if (error) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end('404');
      return;
    }
    response.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    response.end(data);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Demo web em http://localhost:${PORT}/demo-web/`);
});
