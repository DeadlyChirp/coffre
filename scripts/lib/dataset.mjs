// Reads the French split of gretelai/synthetic_pii_finance_multilingual (Apache-2.0).
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parquetReadObjects } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';

export async function readSplit(root, split) {
  const buf = await readFile(join(root, `dataset/France_${split}.parquet`));
  const file = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const rows = await parquetReadObjects({ file, compressors });
  return rows.map((r) => ({
    text: r.generated_text,
    type: r.document_type,
    spans: (typeof r.pii_spans === 'string' ? JSON.parse(r.pii_spans) : r.pii_spans).map((s) => ({
      start: Number(s.start), end: Number(s.end), label: s.label,
    })),
  }));
}
