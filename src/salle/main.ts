import { LETTER } from '../content/letter.ts';
import { STRINGS, type Lang, type Strings } from '../content/strings.ts';
import { apply, LabelBook, type Masked } from '../core/labels.ts';
import { restore } from '../core/restore.ts';
import type { Item, Kind } from '../core/types.ts';
import report from '../data/eval.json';
import { FRAME_SEAL, insertPolicy, type Control, type Down, type FileName, type Up } from '../host/protocol.ts';
import { Cable } from './cable.ts';
import { Engine, type Reading } from './engine.ts';
import { FileError, loadPdf, MAX_CHARS, readFile, tidy } from './files.ts';
import { removeWebRTC, tryToSend, type Outcome } from './proof.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

type Phase = 'loading' | 'ready' | 'cut' | 'reading' | 'done';

const state = {
  lang: (new URLSearchParams(location.search).get('lang') === 'en' ? 'en' : 'fr') as Lang,
  phase: 'loading' as Phase,
  got: 0,
  total: 0,
  problem: null as 'network' | 'integrity' | 'engine' | null,
  wifi: false,
  alsoOffline: false,
  sample: true,
  text: LETTER,
  /** The labels of the document on the desk. They never change while it stays there. */
  book: null as LabelBook | null,
  /** Labels the visitor chose to show. */
  shown: new Set<string>(),
  masked: null as Masked | null,
  reading: null as Reading | null,
  readShare: 0,
  outcomes: [] as Outcome[],
  /** Were all four attempts of the last round refused? */
  refused: false,
  control: null as Control | null,
  answerIsSample: false,
};

let s: Strings = STRINGS[state.lang];
let port: MessagePort | null = null;
const say = (word: Up) => port?.postMessage(word);

// ---------------------------------------------------------------- numbers

const locale = () => (state.lang === 'fr' ? 'fr-FR' : 'en-GB');
const number = (n: number, digits = 0) => new Intl.NumberFormat(locale(), { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
const percent = (x: number, digits = 1) =>
  new Intl.NumberFormat(locale(), { style: 'percent', minimumFractionDigits: digits, maximumFractionDigits: digits }).format(x);
const megabytes = (n: number) => `${number(n / 1e6, 1)}\u00a0${state.lang === 'fr' ? 'Mo' : 'MB'}`;
const duration = (ms: number) => (ms < 1000 ? `${number(ms)}\u00a0ms` : `${number(ms / 1000, 1)}\u00a0s`);

// ---------------------------------------------------------------- what the page says

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

function speak(): void {
  document.body.dataset['phase'] = state.phase;
  document.body.classList.toggle('own', !state.sample);
  $('scope').hidden = state.sample || state.phase !== 'done';
  const big = $('big');
  const sub = $('sub');
  const n = state.masked?.items.length ?? 0;
  let replug = false;
  // One word fills the room; « Wi‑Fi coupé. » needs the smaller size
  big.classList.toggle('alone', !state.wifi);
  if (state.phase === 'loading') {
    if (state.problem === 'network' || state.problem === 'integrity') {
      setText(big, s.failedTitle);
      setText(sub, state.problem === 'network' ? s.failedNetwork : s.failedIntegrity);
      replug = true;
    } else {
      setText(big, s.arriving);
      const all = state.total > 0 && state.got >= state.total;
      setText(sub, all ? s.starting : state.total ? s.bytes(megabytes(state.got), megabytes(state.total)) : '\u00a0');
    }
  } else if (state.phase === 'ready') {
    setText(big, s.unplug);
    setText(sub, state.problem === 'engine' ? s.failedEngine : s.unplugHow);
  } else if (state.phase === 'cut' || state.phase === 'reading') {
    setText(big, state.wifi ? s.cutWifi : s.cut);
    setText(sub, state.phase === 'cut' ? s.trying : s.reading(percent(state.readShare, 0)));
  } else {
    const hidden = state.masked?.items.filter((i) => !state.shown.has(base(i.label))).length ?? 0;
    setText(big, state.sample ? s.done : n ? s.doneOwn(number(hidden), hidden) : s.doneOwnNone);
    if (state.reading && !state.reading.withModel) {
      setText(sub, s.doneRules(number(n)));
      replug = true;
    } else {
      const time = duration(state.reading?.ms ?? 0);
      const line = state.sample ? s.doneSub(number(n), time) : n ? s.doneOwnSub(time) : s.doneNone;
      setText(sub, state.alsoOffline ? `${line} ${s.alsoOffline}` : line);
    }
  }
  $('replug').hidden = !replug;
}

function showOutcome(o: Outcome): void {
  $('proof').hidden = false;
  const row = document.createElement('li');
  const name = document.createElement('span');
  name.textContent = s.way[o.way];
  name.dataset['way'] = o.way;
  const shot = document.createElement('span');
  shot.className = 'shot';
  shot.setAttribute('aria-hidden', 'true');
  row.append(name, shot, verdict(o));
  $('ways').append(row);
}

function tellProof(): void {
  setText($('proof-title'), state.sample ? s.proofTitle : s.proofOwn);
  $('ways').replaceChildren();
  state.outcomes.forEach(showOutcome);
}

function verdict(o: Outcome): HTMLElement {
  if (!o.blocked) {
    const bad = document.createElement('span');
    bad.className = 'through';
    bad.textContent = s.passed;
    return bad;
  }
  const code = document.createElement('code');
  code.textContent = o.directive;
  code.setAttribute('aria-label', s.blockedBy(o.directive ?? ''));
  return code;
}

function translate(): void {
  s = STRINGS[state.lang];
  document.documentElement.lang = state.lang;
  for (const el of document.querySelectorAll<HTMLElement>('[data-s]')) {
    const value = s[el.dataset['s'] as keyof Strings];
    if (typeof value === 'string') setText(el, value);
  }
  for (const el of document.querySelectorAll<HTMLInputElement>('[data-p]')) el.placeholder = s[el.dataset['p'] as 'wordPlaceholder'];
  $('plug').setAttribute('aria-label', s.plugName);
  $('sheet').setAttribute('aria-label', s.sheetName);
  $('lang').lang = state.lang === 'fr' ? 'en' : 'fr';
  tellProof();
  if (state.phase === 'done') draw(true);
  speak();
  tellControl();
  tellMisses();
  tellTrip();
}

// ---------------------------------------------------------------- the letter

const base = (l: string) => l.replace(/_(NOM|PRENOM)$/, '');
const numberOf = (l: string) => l.match(/_(\d+)/)?.[1] ?? '';

/** Writes the text with its bars. `still` puts them straight in place. */
function draw(still: boolean): HTMLElement[] {
  const box = $('letter');
  const nodes: (Node | string)[] = [];
  const bars: HTMLElement[] = [];
  let at = 0;
  for (const item of state.masked?.items ?? []) {
    nodes.push(state.text.slice(at, item.start));
    const open = state.shown.has(base(item.label));
    const el = document.createElement('span');
    el.className = `item${still ? (open ? ' open' : ' on') : ''}`;
    el.textContent = item.text;
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-haspopup', 'dialog');
    const kind = s.kind[item.kind];
    el.setAttribute('aria-label', open ? s.shownName(kind, item.text) : s.barName(kind, numberOf(item.label)));
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      explain(el, item);
    });
    el.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      explain(el, item);
    });
    nodes.push(el);
    bars.push(el);
    at = item.end;
  }
  nodes.push(state.text.slice(at));
  box.classList.toggle('sample', state.sample);
  box.replaceChildren(...nodes);
  return bars;
}

/** The bars fall in reading order, and on a phone the page follows them down. */
async function blackout(bars: HTMLElement[]): Promise<void> {
  if (reduced || !bars.length) {
    for (const el of bars) el.classList.add('on');
    return;
  }
  const step = Math.max(14, Math.min(125, 2300 / bars.length));
  let follow = true;
  const stop = () => (follow = false);
  for (const type of ['wheel', 'touchstart', 'keydown'] as const) addEventListener(type, stop, { once: true, passive: true });
  for (const el of bars) {
    el.classList.add('near');
    const box = el.getBoundingClientRect();
    if (follow && box.bottom > innerHeight - 130) scrollBy({ top: box.bottom - innerHeight * 0.55, behavior: 'smooth' });
    setTimeout(() => el.classList.add('on'), 90);
    await wait(step);
  }
  await wait(330);
  for (const el of bars) el.classList.remove('near');
}

function reason(item: Item): string {
  if (item.source === 'hand') return s.why.hand;
  if (item.source === 'repeat') return s.why.repeat;
  if (item.source === 'model') return s.why.model(percent(Math.min(item.score ?? 0, 0.999)));
  if (item.check === 'invalid') return s.why.invalid;
  if (item.check === 'valid') return item.kind === 'NIR' ? s.why.nir : item.why === 'rib' ? s.why.rib : item.kind === 'IBAN' ? s.why.iban : s.why.luhn;
  return s.why.rule;
}

function explain(el: HTMLElement, item: Item): void {
  const pop = $('why');
  const key = base(item.label);
  const open = state.shown.has(key);
  setText($('why-kind'), `${s.kind[item.kind]} ${numberOf(item.label)}`);
  setText($('why-text'), reason(item));
  const toggle = $<HTMLButtonElement>('why-toggle');
  setText(toggle, open ? s.hide : s.show);
  toggle.onclick = () => {
    if (open) state.shown.delete(key);
    else state.shown.add(key);
    pop.hidePopover();
    const index = [...$('letter').querySelectorAll('.item')].indexOf(el);
    draw(true)[index]?.focus({ preventScroll: true });
    speak();
    tellTrip();
  };
  pop.showPopover();
  const r = el.getClientRects()[0]!;
  const w = pop.offsetWidth;
  const h = pop.offsetHeight;
  pop.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, r.left))}px`;
  pop.style.top = `${r.bottom + 10 + h > innerHeight ? Math.max(12, r.top - h - 10) : r.bottom + 10}px`;
}

const maskedText = () => (state.masked ? apply(state.text, state.masked.items.filter((i) => !state.shown.has(base(i.label)))) : '');

/** Copying from the sheet must not carry what the bars hide. */
$('letter').addEventListener('copy', (e) => {
  const selection = getSelection();
  if (!selection?.rangeCount || !state.masked) return;
  const box = document.createElement('div');
  box.append(selection.getRangeAt(0).cloneContents());
  const labels = new Map(state.masked.items.map((i) => [i.text, i.label]));
  for (const el of box.querySelectorAll<HTMLElement>('.item:not(.open)')) {
    const whole = state.masked.items.find((i) => i.text.includes(el.textContent));
    el.textContent = `[${labels.get(el.textContent) ?? whole?.label ?? '…'}]`;
  }
  e.clipboardData?.setData('text/plain', box.textContent);
  e.preventDefault();
});

function redraw(): void {
  state.masked = state.book!.masked;
  draw(true);
  speak();
  tellTrip();
}

function maskWord(value: string): void {
  const book = state.book;
  if (!book) return;
  const note = $('note');
  const bars = book.mask(value);
  if (typeof bars === 'string') {
    note.textContent = bars === 'missing' ? s.wordMissing(value) : s.wordAlready(value);
    return;
  }
  redraw();
  const undo = document.createElement('button');
  undo.type = 'button';
  undo.className = 'plain';
  undo.textContent = s.undo;
  undo.addEventListener('click', () => {
    book.unmask(value);
    redraw();
    note.replaceChildren();
  });
  note.replaceChildren(s.maskedWord(value, bars), undo);
}

$('letter').addEventListener('click', (e) => {
  if (state.phase !== 'done' || !getSelection()?.isCollapsed) return;
  const spot = document.caretPositionFromPoint?.(e.clientX, e.clientY);
  const range = spot ? null : document.caretRangeFromPoint?.(e.clientX, e.clientY);
  const node = spot?.offsetNode ?? range?.startContainer;
  const at = spot?.offset ?? range?.startOffset ?? 0;
  if (!(node instanceof Text) || node.parentElement !== $('letter')) return;
  const left = node.data.slice(0, at).match(/[\p{L}\p{N}'’-]*$/u)![0];
  const right = node.data.slice(at).match(/^[\p{L}\p{N}'’-]*/u)![0];
  const word = (left + right).replace(/^(?:[ldjmnstc]|qu)['’]/i, '').replace(/^['’-]+|['’-]+$/g, '');
  if (word.length >= 2) maskWord(word);
});

const typed = () => {
  const input = $<HTMLInputElement>('word');
  const value = input.value.trim();
  if (!value) return input.focus();
  input.value = '';
  maskWord(value);
};
$('word-go').addEventListener('click', typed);
$('word').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') typed();
});

// ---------------------------------------------------------------- reading

async function read(text: string, sample: boolean): Promise<void> {
  Object.assign(state, { text, sample, book: null, masked: null, reading: null, readShare: 0 });
  state.shown.clear();
  $('note').replaceChildren();
  $('own-back').hidden = sample;
  draw(true);
  const reading = await engine.read(text, (upTo) => {
    state.readShare = upTo / text.length;
    if (state.phase === 'reading') speak();
  });
  state.reading = reading;
  state.book = new LabelBook(text, reading.spans);
  state.masked = state.book.masked;
}

/**
 * The four attempts, for real, with the text that is on the desk. The first round carries the invented
 * letter. A visitor's own text is only used once that round was refused to the last attempt.
 */
async function prove(text: string): Promise<void> {
  const allowed = state.sample || state.refused;
  state.outcomes = [];
  $('proof').hidden = true;
  tellProof();
  if (!allowed) return;
  const all = await tryToSend(text, () => {});
  state.refused = all.length === 4 && all.every((o) => o.blocked);
  for (const outcome of all) {
    state.outcomes.push(outcome);
    showOutcome(outcome);
    await wait(reduced ? 0 : 150);
  }
}

const engine = new Engine();
const files = new Map<FileName, ArrayBuffer>();

function receive(name: FileName, bytes: ArrayBuffer): void {
  files.set(name, bytes);
  const [model, runtime, vocab, pdf, pdfWorker] = (['model', 'runtime', 'vocab', 'pdf', 'pdfWorker'] as const).map((n) => files.get(n));
  if (model && runtime && vocab) {
    engine.init(model, runtime, vocab);
    for (const n of ['model', 'runtime', 'vocab'] as const) files.delete(n);
    void engine.ready.then((ms) => {
      if (ms === null) state.problem = 'engine';
      if (state.phase === 'loading') {
        state.phase = 'ready';
        speak();
        invite();
      }
    });
  }
  if (pdf && pdfWorker) {
    loadPdf(pdf, pdfWorker);
    files.delete('pdf');
    files.delete('pdfWorker');
  }
}

let nudge = 0;
function invite(): void {
  if (state.phase !== 'ready') return;
  cable.invite();
  nudge = window.setTimeout(invite, 3400);
}

// ---------------------------------------------------------------- the cut

let pulled = false;
async function cut(): Promise<void> {
  if (pulled) return;
  pulled = true;
  clearTimeout(nudge);
  say('cut');
  removeWebRTC();
  insertPolicy(document, FRAME_SEAL);
  state.phase = 'cut';
  speak();
  // The model starts reading at once; what follows only waits for the eye.
  const reading = read(LETTER, true);
  await wait(reduced ? 0 : 420);
  await prove(LETTER);
  tellPolicy();
  if (!state.reading) {
    state.phase = 'reading';
    speak();
  }
  await reading;
  await finish();
}

async function finish(): Promise<void> {
  const bars = draw(false);
  const falling = blackout(bars);
  await wait(reduced ? 0 : Math.min(1500, bars.length * 90));
  state.phase = 'done';
  speak();
  await falling;
  $('acts').hidden = false;
  $('under').hidden = false;
  $('after').hidden = false;
  tellTrip();
}

// ---------------------------------------------------------------- the visitor's own text

async function readOwn(text: string): Promise<void> {
  if (state.phase !== 'done') return;
  const problem = $('own-problem');
  problem.textContent = '';
  let clean = tidy(text);
  if (!clean) {
    problem.textContent = s.refusal.empty;
    $('own').focus();
    return;
  }
  if (clean.length > MAX_CHARS) {
    clean = clean.slice(0, MAX_CHARS);
    problem.textContent = s.cutShort(number(MAX_CHARS));
  }
  $<HTMLTextAreaElement>('answer').value = '';
  state.answerIsSample = false;
  state.phase = 'reading';
  $('acts').hidden = true;
  scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  const reading = read(clean, clean === LETTER);
  speak();
  await Promise.all([reading, prove(clean)]);
  await finish();
}

async function openFile(file: File | undefined): Promise<void> {
  if (!file) return;
  try {
    await readOwn(await readFile(file));
  } catch (err) {
    $('own-problem').textContent = s.refusal[err instanceof FileError ? err.reason : 'broken'];
  }
}

$('own-go').addEventListener('click', () => void readOwn($<HTMLTextAreaElement>('own').value));
$('own-back').addEventListener('click', () => void readOwn(LETTER));
$<HTMLInputElement>('file').addEventListener('change', (e) => {
  const input = e.currentTarget as HTMLInputElement;
  void openFile(input.files?.[0]);
  input.value = '';
});
addEventListener('dragover', (e) => {
  e.preventDefault();
  if (state.phase === 'done') $('yours').classList.add('over');
});
addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) $('yours').classList.remove('over');
});
addEventListener('drop', (e) => {
  e.preventDefault();
  $('yours').classList.remove('over');
  if (state.phase === 'done') void openFile(e.dataTransfer?.files[0]);
});
$('go-own').addEventListener('click', (e) => {
  e.preventDefault();
  $('yours').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  $('own').focus({ preventScroll: true });
});

// ---------------------------------------------------------------- round trip

async function copy(text: string, button: HTMLElement, idle: string): Promise<void> {
  let ok = await navigator.clipboard?.writeText(text).then(() => true, () => false);
  if (!ok) {
    const area = document.createElement('textarea');
    area.value = text;
    area.className = 'unseen';
    document.body.append(area);
    area.select();
    ok = document.execCommand('copy');
    area.remove();
    button.focus({ preventScroll: true });
  }
  button.textContent = ok ? s.copied : s.copyFailed;
  setTimeout(() => (button.textContent = idle), 1800);
}
$('copy').addEventListener('click', () => void copy(maskedText(), $('copy'), s.copyMasked));
$('copy2').addEventListener('click', () => void copy(maskedText(), $('copy2'), s.copyMasked));
$('copy3').addEventListener('click', () => void copy($('restored').textContent ?? '', $('copy3'), s.tripCopy));
$('answer').addEventListener('input', () => {
  state.answerIsSample = false;
  tellTrip();
});
$('sample-answer').addEventListener('click', () => {
  state.answerIsSample = true;
  tellTrip();
});

function tellTrip(): void {
  $('masked').textContent = maskedText();
  $('sample-answer').hidden = !state.sample;
  $('sample-note').hidden = !state.answerIsSample;
  const answer = $<HTMLTextAreaElement>('answer');
  if (state.answerIsSample) answer.value = s.sampleAnswer;
  const out = $('restored');
  const has = answer.value.trim() !== '' && state.masked !== null;
  out.classList.toggle('blank', !has);
  $('copy3').hidden = !has;
  if (!has) {
    out.textContent = s.tripEmpty;
    return;
  }
  const { text, filled, unknown } = restore(answer.value, state.masked!.table);
  const nodes: (Node | string)[] = [];
  let at = 0;
  for (const f of filled) {
    const mark = document.createElement('mark');
    mark.textContent = text.slice(f.start, f.end);
    nodes.push(text.slice(at, f.start), mark);
    at = f.end;
  }
  nodes.push(text.slice(at));
  if (unknown.length) {
    const p = document.createElement('p');
    p.className = 'small';
    p.textContent = s.tripUnknown(unknown.join(', '));
    nodes.push('\n\n', p);
  }
  out.replaceChildren(...nodes);
}

// ---------------------------------------------------------------- measured limits

function tellMisses(): void {
  const { gretel, letters } = report;
  $('miss-lead').textContent = s.missLead(number(gretel.both.documents - gretel.both.documentsWithoutLeak), number(gretel.both.documents), percent(gretel.both.leakRate));
  $('miss-own').textContent = s.missOwn(percent(letters.both.leakRate), number(letters.both.documents));
  $('miss-over').textContent = s.missOver(percent(gretel.both.overMasking));
  const cell = (tag: 'th' | 'td', text: string, scope?: string) => {
    const el = document.createElement(tag);
    el.textContent = text;
    if (scope) el.setAttribute('scope', scope);
    return el;
  };
  const row = (...cells: HTMLElement[]) => {
    const tr = document.createElement('tr');
    tr.append(...cells);
    return tr;
  };
  const head = document.createElement('thead');
  head.append(row(cell('th', s.missKind, 'col'), cell('th', s.missItems, 'col'), ...[s.missRules, s.missModel, s.missBoth].map((x) => cell('th', x, 'col'))));
  const body = document.createElement('tbody');
  type Row = { items: number; recall: number };
  const of = (r: { byKind: object }, k: string) => (r.byKind as Record<string, Row>)[k]?.recall ?? 0;
  for (const [k, v] of Object.entries(gretel.both.byKind as Record<string, Row>)) {
    body.append(
      row(cell('th', s.kind[k as Kind], 'row'), cell('td', number(v.items)), ...[gretel.rules, gretel.model, gretel.both].map((r) => cell('td', percent(of(r, k), 0)))),
    );
  }
  const foot = document.createElement('tfoot');
  foot.append(row(cell('th', s.missLeakRow, 'row'), cell('td', ''), ...[gretel.rules, gretel.model, gretel.both].map((r) => cell('td', percent(r.leakRate)))));
  const caption = document.createElement('caption');
  caption.textContent = s.missFull;
  $('miss-table').replaceChildren(caption, head, body, foot);
}

function tellPolicy(): void {
  $('policy').textContent = state.outcomes.find((o) => o.policy)?.policy ?? '';
}

function tellControl(): void {
  const c = state.control;
  $('control').hidden = !c;
  if (!c) return;
  $('control').textContent = s.controlRow(
    c.before === null ? s.controlNone : String(c.before),
    c.after === null ? (c.directive ? s.controlBlocked(c.directive) : s.controlNone) : String(c.after),
  );
}

// ---------------------------------------------------------------- start

const cable = new Cable({
  svg: document.querySelector<SVGSVGElement>('.cable')!,
  handle: $<HTMLButtonElement>('plug'),
  socket: $('socket'),
  sheet: $('sheet'),
  reduced,
  onPull: () => void cut(),
});

$('lang').addEventListener('click', () => {
  state.lang = state.lang === 'fr' ? 'en' : 'fr';
  say('lang');
  translate();
});
/** Enter works from anywhere while the page is waiting for the plug. */
addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && state.phase === 'ready' && document.activeElement === document.body) cable.release();
});
$('replug').addEventListener('click', () => say('replug'));

/** The visitor turned off the real network: the cable drops by itself. */
addEventListener('offline', () => {
  if (state.phase === 'ready') {
    state.wifi = true;
    cable.release({ x: 40, y: -320 });
  } else if (pulled) {
    state.alsoOffline = true;
    speak();
  }
});

function hear(e: MessageEvent<Down>): void {
  const m = e.data;
  if (m.t === 'plan') state.total = m.total;
  else if (m.t === 'progress') {
    state.got = m.got;
    cable.progress(m.got / state.total);
  } else if (m.t === 'file') receive(m.name, m.bytes);
  else if (m.t === 'failed') {
    if (state.phase === 'loading') state.problem = m.reason;
  } else {
    state.control = m.control;
    tellControl();
  }
  if (state.phase === 'loading') speak();
}

addEventListener('message', (e) => {
  if (e.source !== parent || port || e.data !== 'port' || !e.ports[0]) return;
  port = e.ports[0];
  port.onmessage = hear;
  say('ready');
});

draw(true);
translate();
// Wait for the typeface, or the plug would sit where the fallback font put the socket.
void document.fonts.ready.then(() => dispatchEvent(new Event('resize')));
