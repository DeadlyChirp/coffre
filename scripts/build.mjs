// Builds dist/ in four steps:
//  1. the worker (model runtime), as text;
//  2. the sealed frame, as one self-contained HTML file: script, style and fonts inline;
//  3. the public files (weights, vocabulary, WebAssembly, pdf.js), named by hash, split above 24 MiB;
//  4. the host page, which knows the name, size and sha256 of each of them.
// The policy of the frame lists the sha256 of its own script and style, so it can load nothing else.
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'vite';
import { root } from './lib/root.mjs';
import { ortWithoutUrl } from './lib/vite-ort.mjs';

const dist = join(root, 'dist');
const LIMIT = 24 * 1024 * 1024;
const sha = (buf, enc = 'hex') => createHash('sha256').update(buf).digest(enc);
const common = { root, configFile: false, logLevel: 'warn', publicDir: false };

async function bundle(entry, format, define = {}) {
  const out = await build({
    ...common,
    define,
    plugins: [ortWithoutUrl()],
    build: { write: false, target: 'es2022', assetsInlineLimit: 1e9, cssCodeSplit: false, lib: { entry: join(root, entry), formats: [format], name: 'coffre', cssFileName: 'style' } },
  });
  return (Array.isArray(out) ? out[0] : out).output;
}

await rm(dist, { recursive: true, force: true });
await mkdir(join(dist, 'm'), { recursive: true });
await mkdir(join(dist, 'salle'), { recursive: true });
await cp(join(root, 'public'), dist, { recursive: true });

// 1. Worker. A classic script: a blob: module worker has no URL to resolve against.
const worker = (await bundle('src/salle/worker.ts', 'iife')).find((o) => o.type === 'chunk').code;

// 2. Frame.
const [frame] = (await bundle('src/salle/main.ts', 'es', { __WORKER__: JSON.stringify(worker) })).filter((o) => o.type === 'chunk');
// The HTML parser turns CRLF into LF before hashing, so it is done here first.
const script = frame.code.replace(/\r\n?/g, '\n').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const cssOut = await build({
  ...common,
  build: { write: false, assetsInlineLimit: 1e9, rollupOptions: { input: join(root, 'src/salle/styles.css') } },
});
const style = String((Array.isArray(cssOut) ? cssOut[0] : cssOut).output.find((o) => o.fileName.endsWith('.css')).source).replace(/\r\n?/g, '\n');
const template = await readFile(join(root, 'src/salle/template.html'), 'utf8');
const html = template.replace('/*STYLE*/', () => style).replace('/*SCRIPT*/', () => script);
await writeFile(join(dist, 'salle/index.html'), html);

// 3. Public files.
const nm = join(root, 'node_modules');
const sources = [
  ['vocab', join(root, 'models/rampart/vocab.txt')],
  ['model', join(root, 'models/rampart/model_q4.onnx')],
  ['runtime', join(nm, 'onnxruntime-web/dist/ort-wasm-simd-threaded.wasm')],
  ['pdf', join(nm, 'pdfjs-dist/legacy/build/pdf.min.mjs')],
  ['pdfWorker', join(nm, 'pdfjs-dist/legacy/build/pdf.worker.min.mjs')],
];
const assets = [];
for (const [name, path] of sources) {
  const buf = await readFile(path);
  const id = sha(buf);
  const parts = [];
  for (let at = 0, i = 0; at < buf.length; at += LIMIT, i++) {
    const file = `m/${name}-${id.slice(0, 12)}${buf.length > LIMIT ? `-${i}` : ''}.bin`;
    await writeFile(join(dist, file), buf.subarray(at, at + LIMIT));
    parts.push(`/${file}`);
  }
  assets.push({ name, parts, bytes: buf.length, sha256: id });
}

// 4. Host page and headers.
await build({ ...common, define: { __ASSETS__: JSON.stringify(assets) }, build: { outDir: dist, emptyOutDir: false, target: 'es2022', modulePreload: false } });
const headers = (await readFile(join(root, 'public/_headers'), 'utf8'))
  .replaceAll('{{FRAME_SCRIPT}}', `'sha256-${sha(script, 'base64')}'`)
  .replaceAll('{{FRAME_STYLE}}', `'sha256-${sha(style, 'base64')}'`);
await writeFile(join(dist, '_headers'), headers);

const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
console.log(`frame ${kb(html.length)} (worker ${kb(worker.length)}), files ${(assets.reduce((a, b) => a + b.bytes, 0) / 1e6).toFixed(1)} MB`);
