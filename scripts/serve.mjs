// Static server for local play: npm run build && npm run serve
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }, port = Number(process.env.PORT ?? 4173), root = new URL('../dist/', import.meta.url).pathname;
createServer(async (q, r) => { try { const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, ''), f = join(root, p === '/' ? 'index.html' : p); r.writeHead(200, { 'content-type': type[extname(f)] ?? 'application/octet-stream' }).end(await readFile(f)); } catch { r.writeHead(404).end('Not found'); } }).listen(port, '127.0.0.1', () => console.log(`Civilization Architect on http://localhost:${port}`));
