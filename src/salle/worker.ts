/**
 * Runs the network away from the interface, so that the cable keeps swinging while the model reads.
 * Started from a blob: URL: such a worker inherits the policy of the frame, connect-src 'none' included.
 */
import * as ort from 'onnxruntime-web/wasm';
import { Classifier } from '../core/model/classify.ts';
import { LABELS } from '../core/model/labels.ts';
import { WordPiece } from '../core/model/wordpiece.ts';
import { detect } from '../core/detect.ts';
import type { Span } from '../core/types.ts';

export type ToWorker =
  | { t: 'init'; model: ArrayBuffer; runtime: ArrayBuffer; vocab: ArrayBuffer }
  | { t: 'read'; id: number; text: string };
export type FromWorker =
  | { t: 'ready'; ms: number }
  | { t: 'failed'; message: string }
  | { t: 'progress'; id: number; upTo: number }
  | { t: 'done'; id: number; spans: Span[]; ms: number; tokens: number; withModel: boolean };

const scope = self as unknown as { onmessage: ((e: MessageEvent<ToWorker>) => void) | null; postMessage: (m: FromWorker) => void };
let classifier: Classifier | null = null;
let starting: Promise<void> | null = null;

async function init(message: Extract<ToWorker, { t: 'init' }>): Promise<void> {
  const t0 = performance.now();
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = message.runtime;
  const session = await ort.InferenceSession.create(new Uint8Array(message.model), { executionProviders: ['wasm'] });
  const infer = async (ids: number[]) => {
    const dims = [1, ids.length];
    const out = await session.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), dims),
      attention_mask: new ort.Tensor('int64', new BigInt64Array(ids.length).fill(1n), dims),
      token_type_ids: new ort.Tensor('int64', new BigInt64Array(ids.length), dims),
    });
    return out['logits']!.data as Float32Array;
  };
  classifier = new Classifier(new WordPiece(new TextDecoder().decode(message.vocab)), LABELS, infer);
  await infer([101, 102]); // The first call compiles: better now than under the visitor's eyes.
  scope.postMessage({ t: 'ready', ms: performance.now() - t0 });
}

scope.onmessage = (e) => {
  const m = e.data;
  if (m.t === 'init') {
    starting = init(m).catch((err: unknown) => scope.postMessage({ t: 'failed', message: String(err) }));
    return;
  }
  void (async () => {
    await starting;
    const t0 = performance.now();
    const spans = await detect(m.text, classifier, 'both', (_spans, upTo) => scope.postMessage({ t: 'progress', id: m.id, upTo }));
    scope.postMessage({
      t: 'done',
      id: m.id,
      spans,
      ms: performance.now() - t0,
      tokens: classifier?.tokens(m.text).length ?? 0,
      withModel: classifier !== null,
    });
  })();
};
