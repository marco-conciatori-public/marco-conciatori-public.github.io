// Moving the counting line on the picture: by its two ends, which are buttons, so they work with the keyboard too; by
// dragging the line itself; or, with a mouse or a pen, by drawing a new one. The line is kept in fractions of the
// picture, so it doesn't depend on its size.

import { distanceToLine, type Line, type Point } from './count.ts';

const GRAB = 18; // how close to the line, in CSS pixels, a press grabs it
const SHORTEST = 24; // a new line shorter than this, in CSS pixels, is a click: ignored
const NUDGE = 0.01;
const BIG_NUDGE = 0.05;

// The camera's introduction lies over the picture: following a press there would take the click from its button.
const isOnIntro = (event: PointerEvent) => (event.target as Element).closest('.intro') !== null;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const clampPoint = (p: Point) => ({ x: clamp(p.x), y: clamp(p.y) });

export class LineEditor {
  private line: Line = { a: { x: 0.5, y: 0 }, b: { x: 0.5, y: 1 } };
  private ends: Record<'a' | 'b', HTMLButtonElement>;

  constructor(
    private stage: HTMLElement,
    private onChange: (line: Line) => void,
  ) {
    const end = (name: string) => stage.querySelector<HTMLButtonElement>(`[data-end="${name}"]`)!;
    this.ends = { a: end('a'), b: end('b') };
    for (const name of ['a', 'b'] as const) this.listenToEnd(name);
    stage.addEventListener('pointerdown', (event) => this.press(event));
    stage.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse' || event.buttons) return;
      stage.classList.toggle('on-line', !isOnIntro(event) && this.isOnLine(event));
    });
  }

  /** Puts the line somewhere without telling anyone. */
  place(line: Line) {
    this.line = { a: clampPoint(line.a), b: clampPoint(line.b) };
    for (const name of ['a', 'b'] as const) {
      this.ends[name].style.left = `${this.line[name].x * 100}%`;
      this.ends[name].style.top = `${this.line[name].y * 100}%`;
    }
  }

  private move(line: Line) {
    this.place(line);
    this.onChange(this.line);
  }

  private at(event: PointerEvent): Point {
    const box = this.stage.getBoundingClientRect();
    return { x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height };
  }

  private inPixels(p: Point): Point {
    return { x: p.x * this.stage.clientWidth, y: p.y * this.stage.clientHeight };
  }

  private isOnLine(event: PointerEvent): boolean {
    const line = { a: this.inPixels(this.line.a), b: this.inPixels(this.line.b) };
    return distanceToLine(this.inPixels(this.at(event)), line) < GRAB;
  }

  private follow(target: HTMLElement, event: PointerEvent, onMove: (p: Point) => void) {
    event.preventDefault();
    target.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => {
      if (e.pointerId === event.pointerId) onMove(this.at(e));
    };
    const stop = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return;
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', stop);
      target.removeEventListener('pointercancel', stop);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', stop);
    target.addEventListener('pointercancel', stop);
  }

  private listenToEnd(name: 'a' | 'b') {
    const button = this.ends[name];
    button.addEventListener('pointerdown', (event) => {
      if (event.button) return;
      event.stopPropagation();
      button.focus({ preventScroll: true });
      this.follow(button, event, (p) => this.move({ ...this.line, [name]: p }));
    });
    button.addEventListener('keydown', (event) => {
      const step = event.shiftKey ? BIG_NUDGE : NUDGE;
      const [dx, dy] =
        { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key] ?? [];
      if (dx === undefined || dy === undefined) return;
      event.preventDefault();
      const { x, y } = this.line[name];
      this.move({ ...this.line, [name]: { x: x + dx, y: y + dy } });
    });
  }

  private press(event: PointerEvent) {
    if (event.button || isOnIntro(event)) return;
    const start = this.at(event);
    if (this.isOnLine(event)) {
      const { a, b } = this.line;
      this.follow(this.stage, event, (p) => {
        // the whole line moves, up to where an end meets the border
        const limit = (d: number, u: number, v: number) =>
          Math.min(1 - Math.max(u, v), Math.max(-Math.min(u, v), d));
        const dx = limit(p.x - start.x, a.x, b.x);
        const dy = limit(p.y - start.y, a.y, b.y);
        this.move({ a: { x: a.x + dx, y: a.y + dy }, b: { x: b.x + dx, y: b.y + dy } });
      });
    } else if (event.pointerType !== 'touch') {
      // on a touch screen a drag may be someone scrolling the page
      this.follow(this.stage, event, (p) => {
        const [from, to] = [this.inPixels(start), this.inPixels(clampPoint(p))];
        if (Math.hypot(to.x - from.x, to.y - from.y) >= SHORTEST) this.move({ a: start, b: p });
      });
    }
  }
}
