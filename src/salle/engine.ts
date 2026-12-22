import type { Span } from '../core/types.ts';
import type { FromWorker, ToWorker } from './worker.ts';

/** Source of the worker, bundled first by scripts/build.mjs. */
declare const __WORKER__: string;

export interface Reading {
  spans: Span[];
  ms: number;
  tokens: number;
  withModel: boolean;
}

export class Engine {
  private readonly worker: Worker;
  private next = 1;
  private readonly waiting = new Map<number, { resolve: (r: Reading) => void; progress?: (upTo: number) => void }>();
  /** Milliseconds to start the model, or null when it is not there. */
  ready: Promise<number | null>;

  constructor() {
    const url = URL.createObjectURL(new Blob([__WORKER__], { type: 'text/javascript' }));
    this.worker = new Worker(url);
    let settle: (ms: number | null) => void;
    this.ready = new Promise((r) => (settle = r));
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => {
      const m = e.data;
      if (m.t === 'ready') settle(m.ms);
      else if (m.t === 'failed') settle(null);
      else if (m.t === 'progress') this.waiting.get(m.id)?.progress?.(m.upTo);
      else {
        this.waiting.get(m.id)?.resolve(m);
        this.waiting.delete(m.id);
      }
    };
    this.worker.onerror = () => settle(null);
  }

  init(model: ArrayBuffer, runtime: ArrayBuffer, vocab: ArrayBuffer): void {
    this.post({ t: 'init', model, runtime, vocab }, [model, runtime, vocab]);
  }

  read(text: string, progress?: (upTo: number) => void): Promise<Reading> {
    const id = this.next++;
    return new Promise((resolve) => {
      this.waiting.set(id, { resolve, ...(progress ? { progress } : {}) });
      this.post({ t: 'read', id, text });
    });
  }

  private post(m: ToWorker, transfer: Transferable[] = []): void {
    this.worker.postMessage(m, transfer);
  }
}
