/** Four real attempts to send the letter out of the frame, and what the browser answered. */
export type Way = 'fetch' | 'websocket' | 'image' | 'form';

export interface Outcome {
  way: Way;
  blocked: boolean;
  /** Directive named by the browser in its `securitypolicyviolation` event. */
  directive: string | null;
  policy: string | null;
}

const PAUSE = 400;

/**
 * Resolves with the violation event of one attempt, or null after a short wait. Two policies are in
 * force after the cut (the header and the inserted one), so two events come: the header is preferred.
 */
function violation(expect: RegExp): Promise<SecurityPolicyViolationEvent | null> {
  return new Promise((resolve) => {
    const heard: SecurityPolicyViolationEvent[] = [];
    const done = () => {
      clearTimeout(timer);
      document.removeEventListener('securitypolicyviolation', on);
      resolve(heard.find((e) => e.originalPolicy.includes('frame-ancestors')) ?? heard[0] ?? null);
    };
    const on = (e: SecurityPolicyViolationEvent) => {
      if (!expect.test(e.effectiveDirective)) return;
      if (!heard.length) setTimeout(done, 15);
      heard.push(e);
    };
    const timer = setTimeout(done, PAUSE);
    document.addEventListener('securitypolicyviolation', on);
  });
}

export async function tryToSend(text: string, onOutcome: (o: Outcome) => void): Promise<Outcome[]> {
  const origin = new URL(document.URL).origin;
  const target = `${origin}/temoin.txt`;
  const short = encodeURIComponent(text.slice(0, 600));
  const ways: [Way, RegExp, (passed: () => void) => void][] = [
    ['fetch', /^connect-src/, (passed) => void fetch(target, { method: 'POST', body: text, mode: 'no-cors' }).then(passed, () => {})],
    [
      'websocket',
      /^connect-src/,
      (passed) => {
        try {
          const ws = new WebSocket(`${origin.replace(/^http/, 'ws')}/temoin.txt?${short}`);
          ws.onopen = passed;
        } catch {
          // Some browsers throw instead of failing later. The event is what counts.
        }
      },
    ],
    [
      'image',
      /^img-src/,
      (passed) => {
        const img = new Image();
        img.onload = passed;
        img.src = `${target}?${short}`;
      },
    ],
    [
      'form',
      /^form-action/,
      () => {
        // Aimed at an empty inner frame: a refused submission would otherwise replace this page by an error page.
        const inner = document.createElement('iframe');
        inner.name = 'essai';
        inner.className = 'attempt';
        inner.hidden = true;
        document.body.append(inner);
        const form = document.createElement('form');
        form.target = 'essai';
        form.method = 'post';
        form.action = target;
        const field = document.createElement('textarea');
        field.name = 'lettre';
        field.value = text;
        form.append(field);
        form.hidden = true;
        document.body.append(form);
        form.className = 'attempt';
        form.submit();
      },
    ],
  ];
  const all: Outcome[] = [];
  for (const [way, expect, attempt] of ways) {
    let passed = false;
    const wait = violation(expect);
    attempt(() => (passed = true));
    const e = await wait;
    document.querySelectorAll('.attempt').forEach((el) => el.remove());
    const outcome = { way, blocked: e !== null && !passed, directive: e?.effectiveDirective ?? null, policy: e?.originalPolicy ?? null };
    all.push(outcome);
    onOutcome(outcome);
  }
  return all;
}

/** `connect-src` says nothing about WebRTC, so the constructors go before any document comes in. */
export function removeWebRTC(): boolean {
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'WebTransport']) {
    try {
      Object.defineProperty(window, name, { value: undefined, configurable: false, writable: false });
    } catch {
      return false;
    }
  }
  return typeof RTCPeerConnection === 'undefined';
}
