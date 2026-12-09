// Servidor local simples para testar o sistema no próprio computador (modo demonstração).
// Uso: npm run demo  → abra http://localhost:8080
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = fileURLToPath(new URL('..', import.meta.url));
const tipos = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const porta = Number(process.env.PORT || 8080);

export function iniciarServidor(p = porta) {
  return new Promise(res => {
    const s = createServer(async (req, resp) => {
      let caminho = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (caminho.endsWith('/')) caminho += 'index.html';
      if (caminho === '/config.js') { resp.writeHead(200, { 'content-type': 'text/javascript' }); return resp.end('window.CONFIG = { demo: true };'); }
      const arq = normalize(join(raiz, caminho));
      if (!arq.startsWith(raiz) || caminho.includes('node_modules') || caminho.startsWith('/tests')) { resp.writeHead(404); return resp.end(); }
      try { const d = await readFile(arq); resp.writeHead(200, { 'content-type': tipos[extname(arq)] || 'application/octet-stream' }); resp.end(d); }
      catch { resp.writeHead(404); resp.end('não encontrado'); }
    }).listen(p, () => res(s));
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) iniciarServidor().then(() => console.log(`Demonstração em http://localhost:${porta} (senha: demo1234)`));
