// Downloads the model weights and the evaluation dataset at a pinned revision
// and refuses any file whose sha256 differs. Data files only: onnx, json, txt, parquet.
// Usage: node scripts/fetch-assets.mjs models | dataset | all
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pins = JSON.parse(await readFile(join(root, 'scripts/assets.lock.json'), 'utf8'));
const wanted = process.argv[2] ?? 'models';

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

for (const group of pins.groups) {
  if (wanted !== 'all' && group.kind !== wanted) continue;
  for (const file of group.files) {
    const target = join(root, group.dir, file.as ?? file.path);
    const existing = await readFile(target).catch(() => null);
    if (existing && sha256(existing) === file.sha256) {
      console.log(`ok       ${group.dir}/${file.as ?? file.path}`);
      continue;
    }
    const url = `https://huggingface.co/${group.repo}/resolve/${group.revision}/${file.path}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const got = sha256(buf);
    if (file.sha256 && got !== file.sha256) throw new Error(`sha256 mismatch for ${url}: ${got}`);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, buf);
    console.log(`fetched  ${group.dir}/${file.as ?? file.path}  ${buf.length} bytes  ${got}`);
  }
}
