// Static server that applies a Cloudflare Workers `_headers` file, for the local preview and the tests.
// Same rules as Cloudflare: every matching block applies, a header set twice is joined with a comma,
// `! Name` removes one set by an earlier block.
// Usage: node scripts/serve.mjs [directory=dist] [port=5182]
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.bin': 'application/octet-stream',
};

export function parseHeaders(source) {
  const blocks = [];
  for (const line of source.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      const pattern = line.trim().replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
      blocks.push({ match: new RegExp(`^${pattern}$`), rules: [] });
    } else if (line.trim().startsWith('!')) blocks.at(-1).rules.push({ remove: line.trim().slice(1).trim().toLowerCase() });
    else {
      const at = line.indexOf(':');
      blocks.at(-1).rules.push({ name: line.slice(0, at).trim().toLowerCase(), value: line.slice(at + 1).trim() });
    }
  }
  return (path) => {
    const out = {};
    for (const b of blocks) {
      if (!b.match.test(path)) continue;
      for (const r of b.rules) {
        if (r.remove) delete out[r.remove];
        else out[r.name] = out[r.name] ? `${out[r.name]}, ${r.value}` : r.value;
      }
    }
    return out;
  };
}

/** Starts the server. `log` receives every request that reaches it. */
export async function serve(dir, port, log = () => {}) {
  const base = resolve(dir);
  const headersFor = parseHeaders(await readFile(join(base, '_headers'), 'utf8').catch(() => ''));
  const server = createServer((req, res) => {
    answer(req, res).catch((err) => {
      console.error(req.url, err);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  async function answer(req, res) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    log({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString('utf8') });
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
    let file = normalize(join(base, path));
    if (!file.startsWith(base) || path === '/_headers') return res.writeHead(404).end();
    if ((await stat(file).catch(() => null))?.isDirectory()) file = join(file, 'index.html');
    const body = await readFile(file).catch(() => null);
    if (!body) return res.writeHead(404, headersFor(path)).end('404');
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-length': body.length, ...headersFor(path) });
    res.end(req.method === 'HEAD' ? undefined : body);
  }
  await new Promise((ok, ko) => server.once('error', ko).listen(port, '127.0.0.1', ok));
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir = 'dist', port = '5182'] = process.argv.slice(2);
  await serve(dir, Number(port));
  console.log(`http://127.0.0.1:${port}/ serves ${dir} with its _headers`);
}
