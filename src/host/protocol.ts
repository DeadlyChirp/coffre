/**
 * What may travel between the page that has the network (host) and the frame that has the letter.
 *
 * Down: the public files, their progress, and the answer to the cut.
 * Up: one word out of four. The host compares with ===, so there is no field in which a piece of
 * the document could travel, even by mistake.
 */
export const UP = ['ready', 'cut', 'replug', 'lang'] as const;
export type Up = (typeof UP)[number];

export const isUp = (data: unknown): data is Up => typeof data === 'string' && (UP as readonly string[]).includes(data);

export type FileName = 'model' | 'vocab' | 'runtime' | 'pdf' | 'pdfWorker';

/** Result of the host's own attempt to reach its server, just before and just after the cut. */
export interface Control {
  before: number | null;
  after: number | null;
  directive: string | null;
}

export type Down =
  | { t: 'plan'; total: number }
  | { t: 'progress'; got: number }
  | { t: 'file'; name: FileName; bytes: ArrayBuffer }
  | { t: 'failed'; reason: 'network' | 'integrity' }
  | { t: 'sealed'; control: Control };

/**
 * Inserted by the host as soon as the frame is loaded, long before a document is opened. The header of
 * the frame does not stop it from going to another address of this site, with words in the address.
 */
export const HOST_GUARD = "frame-src 'none'";

/** Policy inserted by the host when the plug is pulled: nothing can be loaded or framed any more. */
export const HOST_SEAL =
  "default-src 'none'; connect-src 'none'; img-src 'none'; script-src 'none'; style-src 'none'; font-src 'none'; frame-src 'none'; worker-src 'none'; form-action 'none'";

/** Policy inserted by the frame itself: no further script of any kind, WebAssembly excepted. */
export const FRAME_SEAL =
  "default-src 'none'; connect-src 'none'; img-src 'none'; script-src 'wasm-unsafe-eval'; font-src data:; style-src 'unsafe-inline'; frame-src 'none'; worker-src 'none'; form-action 'none'";

export function insertPolicy(doc: Document, policy: string): void {
  const meta = doc.createElement('meta');
  meta.httpEquiv = 'Content-Security-Policy';
  meta.content = policy;
  doc.head.prepend(meta);
}
