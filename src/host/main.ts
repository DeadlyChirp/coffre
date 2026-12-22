import { HOST_GUARD, HOST_SEAL, insertPolicy, isUp, type Control, type Down, type FileName } from './protocol.ts';

interface Asset {
  name: FileName;
  parts: string[];
  bytes: number;
  sha256: string;
}
/** Written by scripts/build.mjs: file names carry their hash, large files are split below 25 MiB. */
declare const __ASSETS__: Asset[];

const frame = document.querySelector<HTMLIFrameElement>('#salle')!;
const abort = new AbortController();
let sealed = false;
let port: MessagePort | null = null;
const send = (message: Down, transfer: Transferable[] = []) => port?.postMessage(message, transfer);

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function download(asset: Asset, onBytes: (n: number) => void): Promise<ArrayBuffer> {
  const whole = new Uint8Array(asset.bytes);
  let at = 0;
  for (const part of asset.parts) {
    const res = await fetch(part, { signal: abort.signal });
    if (!res.ok || !res.body) throw new Error('network');
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (at + value.length > whole.length) throw new Error('integrity');
      whole.set(value, at);
      at += value.length;
      onBytes(value.length);
    }
  }
  if (at !== asset.bytes || hex(await crypto.subtle.digest('SHA-256', whole)) !== asset.sha256) throw new Error('integrity');
  return whole.buffer;
}

async function feed(): Promise<void> {
  const total = __ASSETS__.reduce((sum, a) => sum + a.bytes, 0);
  let got = 0;
  send({ t: 'plan', total });
  try {
    await Promise.all(
      __ASSETS__.map(async (asset) => {
        const bytes = await download(asset, (n) => {
          got += n;
          send({ t: 'progress', got });
        });
        if (!sealed) send({ t: 'file', name: asset.name, bytes }, [bytes]);
      }),
    );
  } catch (err) {
    if (sealed) return;
    abort.abort();
    send({ t: 'failed', reason: err instanceof Error && err.message === 'integrity' ? 'integrity' : 'network' });
  }
}

const probe = () => fetch('/temoin.txt', { cache: 'no-store' }).then((r) => r.status).catch(() => null);

/** The cut on this side: stop the downloads, forbid everything, then check that it holds. */
async function seal(): Promise<void> {
  if (sealed) return;
  sealed = true;
  abort.abort();
  const control: Control = { before: await probe(), after: null, directive: null };
  document.addEventListener('securitypolicyviolation', (e) => (control.directive ??= e.effectiveDirective), { once: true });
  insertPolicy(document, HOST_SEAL);
  control.after = await probe();
  // The violation event is queued just after the refused fetch settles.
  await new Promise((r) => setTimeout(r, 30));
  send({ t: 'sealed', control });
}

function start(): void {
  insertPolicy(document, HOST_GUARD);
  const channel = new MessageChannel();
  port = channel.port1;
  port.onmessage = (e: MessageEvent<unknown>) => {
    if (!isUp(e.data)) return;
    if (e.data === 'ready') void feed();
    else if (e.data === 'cut') void seal();
    else if (e.data === 'replug') location.reload();
    else if (!sealed) {
      const url = new URL(location.href);
      const en = url.searchParams.get('lang') === 'en';
      if (en) url.searchParams.delete('lang');
      else url.searchParams.set('lang', 'en');
      history.replaceState(null, '', url);
      document.documentElement.lang = en ? 'fr' : 'en';
    }
  };
  // The frame has an opaque origin: '*' is the only possible target, and only a port is sent.
  frame.contentWindow!.postMessage('port', '*', [channel.port2]);
  frame.focus();
}

const lang = new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'fr';
document.documentElement.lang = lang;
frame.addEventListener('load', start, { once: true });
frame.src = lang === 'en' ? '/salle/?lang=en' : '/salle/';
