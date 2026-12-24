import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { preparePreview } from './prepare-preview.mjs';

console.log('Preview', preparePreview());

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png'
};
const port = Number(process.argv[2] || 4173);
const host = process.argv[3] || '127.0.0.1';
const allowed = /^(index\.html|offline\.html|versions\.js|history\/(?:index\.json|v\d{3,}\.html)|LICENSE|download\.js|style\.css|imaging\.js|ai-detector\.js|app\.js|version\.js|locales\.js|site\.js|sitemap\.xml|sw\.js|manifest\.webmanifest|icons\/app-\d+\.png|vendor\/ort(?:\.wasm\.min\.js|-wasm-simd-threaded\.(?:mjs|wasm))|models\/docaligner-lcnet100\.onnx)$/;

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  const file = path === '/' ? 'index.html' : path.slice(1);
  if (allowed.test(file)) {
    try {
      const data = await readFile(new URL('../' + file, import.meta.url));
      res.writeHead(200, { 'Content-Type': types[extname(file)] || 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.end(data);
      return;
    } catch { /* Report missing assets below. */ }
  }
  res.writeHead(404).end();
}).listen(port, host, () => console.log(`http://${host}:${port}/`));
