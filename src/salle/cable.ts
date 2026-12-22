/**
 * The cable: a rope of points joined by fixed lengths (Verlet integration), drawn as SVG paths.
 * Its colour is the loading bar: orange runs down from the top edge as the bytes arrive.
 */
interface Point {
  x: number;
  y: number;
  px: number;
  py: number;
}

const COUNT = 20;
const GRAVITY = 2600;
const STEP = 1 / 120;
const PULL = 44;

export interface CableOptions {
  svg: SVGSVGElement;
  /** The button drawn over the plug: focus, tap, drag. */
  handle: HTMLButtonElement;
  /** The empty port on the sheet. */
  socket: HTMLElement;
  sheet: HTMLElement;
  reduced: boolean;
  onPull: () => void;
}

export class Cable {
  private readonly o: CableOptions;
  private points: Point[] = [];
  private length = 0;
  private state: 'plugged' | 'swinging' | 'falling' | 'gone' = 'plugged';
  private anchor = { x: 0, y: 0 };
  private seat = { x: 0, y: 0 };
  /** Which way the cable leaves the plug, per link: a little towards its anchor. */
  private get lean(): number {
    return Math.max(-0.16, Math.min(0.16, (this.anchor.x - this.seat.x) / 900));
  }
  /** How far the hand has pulled the plug out of its seat, before it gives way. */
  private tug = { x: 0, y: 0 };
  private pulses: number[] = [];
  private shown = 0;
  private target = 0;
  private last = 0;
  private carry = 0;
  private since = 0;
  private frame = 0;
  private readonly sleeve: SVGPathElement;
  private readonly fill: SVGPathElement;
  private readonly shine: SVGPathElement;
  private readonly bulge: SVGPathElement;
  private readonly plug: SVGGElement;
  /** Hides the part of the plug that is inside the socket. */
  private readonly slot: SVGRectElement;

  constructor(options: CableOptions) {
    this.o = options;
    const q = <T extends SVGElement>(s: string) => options.svg.querySelector<T>(s)!;
    this.sleeve = q('.sleeve');
    this.fill = q('.fill');
    this.shine = q('.shine');
    this.bulge = q('.bulge');
    this.plug = q('.plug');
    this.slot = q('#slot-rect');
    this.place();
    this.hang();
    addEventListener('resize', () => {
      if (this.state !== 'plugged') return;
      this.place();
      this.hang();
      this.draw();
    });
    this.listen();
    if (options.reduced) this.draw();
    else this.frame = requestAnimationFrame(this.tick);
  }

  /** Share of the bytes already here, 0 to 1. */
  progress(share: number): void {
    this.target = share;
    if (this.o.reduced) {
      this.shown = share;
      this.draw();
    } else if (this.pulses.length < 4 && (this.pulses.at(-1) ?? 1) > 0.16) this.pulses.push(0);
  }

  /** A small lift of the plug, to say that it moves. */
  invite(): void {
    if (this.o.reduced || this.state !== 'plugged' || this.tug.y) return;
    const t0 = performance.now();
    const lift = (now: number) => {
      if (this.state !== 'plugged') return;
      const t = Math.min(1, (now - t0) / 620);
      this.tug.y = -9 * Math.sin(Math.PI * t) * (1 - t * 0.35);
      if (t < 1) requestAnimationFrame(lift);
      else this.tug.y = 0;
    };
    requestAnimationFrame(lift);
  }

  /** Pulls the plug out. `kick` is the speed of the hand, in pixels per second. */
  release(kick = { x: 90, y: -760 }): void {
    if (this.state !== 'plugged') return;
    this.o.handle.disabled = true;
    this.o.handle.hidden = true;
    this.o.socket.classList.add('empty');
    if (this.o.reduced) {
      this.gone();
      this.o.onPull();
      return;
    }
    this.state = 'swinging';
    this.o.svg.querySelector('#slot-clip')!.removeAttribute('clip-path');
    this.since = 0;
    const end = this.points[COUNT - 1]!;
    end.px = end.x - kick.x * STEP;
    end.py = end.y - kick.y * STEP;
    navigator.vibrate?.(14);
    this.o.sheet.animate(
      [
        { transform: `translateY(${Math.max(-10, this.tug.y * 0.12)}px)` },
        { transform: 'translateY(9px) rotate(.25deg)', offset: 0.28, easing: 'cubic-bezier(.3,0,.3,1)' },
        { transform: 'translateY(-3px) rotate(-.08deg)', offset: 0.6 },
        { transform: 'none' },
      ],
      { duration: 460, easing: 'cubic-bezier(.2,.7,.3,1)' },
    );
    this.o.onPull();
  }

  private place(): void {
    const box = this.o.socket.getBoundingClientRect();
    this.seat = { x: box.left + box.width / 2 + scrollX, y: box.top + scrollY + 6 };
    const wide = innerWidth >= 900;
    this.anchor = { x: Math.min(this.seat.x + (wide ? 150 : 46), document.documentElement.clientWidth - 16), y: -26 };
    this.o.svg.setAttribute('width', String(document.documentElement.clientWidth));
    this.o.svg.setAttribute('height', String(innerHeight));
    this.slot.setAttribute('height', String(300 + this.seat.y + 3));
    const h = this.o.handle.style;
    h.left = `${this.seat.x - 32}px`;
    h.top = `${this.seat.y - 78}px`;
  }

  /** The top of the plug, where the cable leaves it. */
  private get collar() {
    return { x: this.seat.x + this.tug.x, y: this.seat.y - 58 + this.tug.y };
  }

  private hang(): void {
    const a = this.anchor;
    const b = this.collar;
    this.length = (Math.hypot(b.x - a.x, b.y - a.y) * 1.025) / (COUNT - 1);
    this.points = Array.from({ length: COUNT }, (_, i) => {
      const t = i / (COUNT - 1);
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      return { x, y, px: x, py: y };
    });
    for (let i = 0; i < 240; i++) this.simulate();
  }

  private listen(): void {
    const { handle } = this.o;
    let from: { x: number; y: number; t: number } | null = null;
    let moved = false;
    handle.addEventListener('pointerdown', (e) => {
      if (handle.disabled) return;
      from = { x: e.clientX, y: e.clientY, t: e.timeStamp };
      moved = false;
      handle.setPointerCapture(e.pointerId);
      handle.classList.add('held');
    });
    handle.addEventListener('pointermove', (e) => {
      if (!from || this.state !== 'plugged') return;
      const dx = e.clientX - from.x;
      const dy = e.clientY - from.y;
      const d = Math.hypot(dx, dy);
      if (d > 6) moved = true;
      if (!moved) return;
      // The socket resists: the plug follows the hand at a third of its travel, then lets go.
      this.tug = { x: dx * 0.16, y: Math.min(3, dy * 0.34) };
      this.o.sheet.style.transform = `translateY(${Math.max(-9, dy * 0.08)}px)`;
      if (d > PULL && dy < 12) {
        const speed = Math.min(1500, (d / Math.max(16, e.timeStamp - from.t)) * 1000);
        from = null;
        this.o.sheet.style.transform = '';
        handle.classList.remove('held');
        this.release({ x: (dx / d) * speed * 0.6, y: (dy / d) * speed - 240 });
      }
    });
    const drop = () => {
      from = null;
      handle.classList.remove('held');
      this.o.sheet.style.transform = '';
      if (this.state === 'plugged') this.tug = { x: 0, y: 0 };
    };
    handle.addEventListener('pointerup', drop);
    handle.addEventListener('pointercancel', drop);
    // A tap, Enter and Space all end up here. A drag that stopped too early does not.
    handle.addEventListener('click', (e) => {
      if (moved && e.detail !== 0) {
        moved = false;
        return;
      }
      this.release();
    });
  }

  private simulate(): void {
    const n = COUNT - 1;
    const free = this.state !== 'plugged';
    for (let i = 0; i < COUNT; i++) {
      const p = this.points[i]!;
      if ((i === 0 && this.state !== 'falling') || (i === n && !free)) continue;
      const vx = (p.x - p.px) * 0.994;
      const vy = (p.y - p.py) * 0.994;
      p.px = p.x;
      p.py = p.y;
      p.x += vx;
      p.y += vy + GRAVITY * STEP * STEP;
    }
    const a = this.points[0]!;
    const b = this.points[n]!;
    if (this.state !== 'falling') Object.assign(a, this.anchor);
    if (!free) Object.assign(b, this.collar);
    for (let k = 0; k < 18; k++) {
      // A real cable leaves its plug straight up before it bends.
      if (!free) {
        for (const j of [1, 2]) Object.assign(this.points[n - j]!, { x: b.x + this.lean * this.length * j * j, y: b.y - this.length * j });
      }
      for (let i = 0; i < n; i++) {
        const p = this.points[i]!;
        const q = this.points[i + 1]!;
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const d = Math.hypot(dx, dy) || 1e-6;
        const off = (d - this.length) / d;
        // The plug is heavy: it drags the cable more than the cable drags it.
        let wp = 0.5;
        let wq = 0.5;
        if (i === 0 && this.state !== 'falling') [wp, wq] = [0, 1];
        if (i + 1 === n) [wp, wq] = free ? [0.88, 0.12] : [1, 0];
        p.x += dx * off * wp;
        p.y += dy * off * wp;
        q.x -= dx * off * wq;
        q.y -= dy * off * wq;
      }
      // Stiffness: a point may not fold back on the one two places away.
      for (let i = 0; i < n - 1; i++) {
        const p = this.points[i]!;
        const q = this.points[i + 2]!;
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const d = Math.hypot(dx, dy) || 1e-6;
        const min = this.length * (free ? 1.86 : 1.97);
        if (d >= min) continue;
        const off = ((d - min) / d) * 0.25;
        const lockP = (i === 0 && this.state !== 'falling') || (i === n && !free);
        const lockQ = i + 2 === n && !free;
        if (!lockP) {
          p.x += dx * off;
          p.y += dy * off;
        }
        if (!lockQ) {
          q.x -= dx * off;
          q.y -= dy * off;
        }
      }
    }
  }

  private readonly tick = (now: number): void => {
    const dt = Math.min(0.05, (now - (this.last || now)) / 1000);
    this.last = now;
    this.carry += dt;
    while (this.carry >= STEP) {
      this.simulate();
      this.carry -= STEP;
    }
    this.shown += (this.target - this.shown) * Math.min(1, dt * 9);
    if (this.target === 1 && this.shown > 0.995) this.shown = 1;
    this.pulses = this.pulses.map((p) => p + dt * 1.7).filter((p) => p < 1);
    if (this.state !== 'plugged') {
      this.since += dt;
      if (this.state === 'swinging' && this.since > 0.62) this.state = 'falling';
      if (this.state === 'falling' && this.points.every((p) => p.y > innerHeight + 120)) return this.gone();
      if (this.since > 4) return this.gone();
    }
    this.draw();
    this.frame = requestAnimationFrame(this.tick);
  };

  private gone(): void {
    this.state = 'gone';
    cancelAnimationFrame(this.frame);
    this.o.svg.remove();
    this.o.handle.remove();
  }

  private draw(): void {
    const p = this.points;
    let d = `M${p[0]!.x.toFixed(1)} ${p[0]!.y.toFixed(1)}`;
    for (let i = 1; i < COUNT - 1; i++) {
      const c = p[i]!;
      const m = p[i + 1]!;
      d += `Q${c.x.toFixed(1)} ${c.y.toFixed(1)} ${((c.x + m.x) / 2).toFixed(1)} ${((c.y + m.y) / 2).toFixed(1)}`;
    }
    const end = p[COUNT - 1]!;
    d += `L${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
    for (const path of [this.sleeve, this.fill, this.shine, this.bulge]) path.setAttribute('d', d);
    this.fill.style.strokeDasharray = `${this.shown} 2`;
    this.shine.style.strokeDasharray = `${this.shown} 2`;
    const at = this.pulses.filter((x) => x <= this.shown);
    this.bulge.style.strokeDasharray = at.length ? dashes([...at].reverse()) : '0 2';

    let angle = 0;
    if (this.state !== 'plugged') {
      const before = p[COUNT - 3]!;
      angle = (Math.atan2(end.y - before.y, end.x - before.x) * 180) / Math.PI - 90;
    } else angle = this.tug.x * 0.8;
    this.plug.setAttribute('transform', `translate(${end.x.toFixed(1)} ${end.y.toFixed(1)}) rotate(${angle.toFixed(1)})`);
  }
}

/** Short thick dashes at the given places along a path of length 1. */
function dashes(places: number[]): string {
  const out: number[] = [0];
  let at = 0;
  for (const p of places) {
    const from = Math.max(at, p);
    out.push(from - at, 0.012);
    at = from + 0.012;
  }
  out.push(2);
  return out.map((x) => x.toFixed(4)).join(' ');
}
