// Loads the same WebAssembly runtime as the browser (onnxruntime-web), but from Node.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as ort from 'onnxruntime-web/wasm';
import { root } from './root.mjs';
import { WordPiece } from '../../src/core/model/wordpiece.ts';
import { Classifier, DEFAULTS } from '../../src/core/model/classify.ts';

export { root };

export async function loadClassifier(options = DEFAULTS) {
  const dir = join(root, 'models/rampart');
  const [weights, vocab, config] = await Promise.all([
    readFile(join(dir, 'model_q4.onnx')),
    readFile(join(dir, 'vocab.txt'), 'utf8'),
    readFile(join(dir, 'config.json'), 'utf8').then(JSON.parse),
  ]);
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(weights, { executionProviders: ['wasm'] });
  const infer = async (ids) => {
    const dims = [1, ids.length];
    const big = BigInt64Array.from(ids, BigInt);
    const feeds = {
      input_ids: new ort.Tensor('int64', big, dims),
      attention_mask: new ort.Tensor('int64', new BigInt64Array(ids.length).fill(1n), dims),
      token_type_ids: new ort.Tensor('int64', new BigInt64Array(ids.length), dims),
    };
    const wanted = Object.fromEntries(session.inputNames.map((n) => [n, feeds[n]]));
    const out = await session.run(wanted);
    return out[session.outputNames[0]].data;
  };
  const labels = Object.entries(config.id2label).sort((a, b) => a[0] - b[0]).map((e) => e[1]);
  return { classifier: new Classifier(new WordPiece(vocab), labels, infer, options), session };
}
