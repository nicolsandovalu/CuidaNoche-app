// Servidor estático mínimo para desarrollo: node serve.js [puerto]
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('.', import.meta.url));
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const puerto = Number(process.argv[2]) || 8080;

createServer(async (req, res) => {
  const ruta = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '') || 'index.html';
  if (ruta.startsWith('..') || ruta.startsWith('tests')) { res.writeHead(403).end(); return; }
  try {
    const cuerpo = await readFile(join(raiz, ruta));
    res.writeHead(200, { 'Content-Type': tipos[extname(ruta)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(cuerpo);
  } catch {
    res.writeHead(404).end('No encontrado');
  }
}).listen(puerto, () => console.log(`http://localhost:${puerto}`));
