// What the visitor counting demo draws over the video: the boxes with their class, the way each object came, and the
// counting line with the strip around it in which objects are counted. Everything is given in pixels of the frames the
// detector saw, and scaled to the canvas here.

import type { Line, Point } from './count.ts';

export interface Seen {
  group: number;
  box: [number, number, number, number];
  trail: Point[]; // the last positions of its centre, oldest first
  counted: boolean;
}

export interface Look {
  names: string[]; // of one object of each group, for the labels
  colours: string[]; // of each group
}

const LINE_COLOUR = '#ffffff';
const DARK = '#141517';

export class Overlay {
  private context: CanvasRenderingContext2D;
  private scale = 1; // from the detector's pixels to CSS pixels

  constructor(
    private canvas: HTMLCanvasElement,
    private look: Look,
  ) {
    this.context = canvas.getContext('2d')!;
  }

  /** Fits the canvas to its size on the page, for frames `width` pixels wide. */
  resize(width: number) {
    const { clientWidth, clientHeight } = this.canvas;
    const density = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(clientWidth * density);
    this.canvas.height = Math.round(clientHeight * density);
    this.context.setTransform(density, 0, 0, density, 0, 0);
    this.scale = clientWidth / width;
  }

  /** `picture` is what to draw it all on, if it isn't the video under the canvas; mirrored if asked. */
  draw(seen: Seen[], line: Line, distance: number, picture?: ImageBitmap, mirrored = false) {
    const { context: c, canvas } = this;
    const { clientWidth: width, clientHeight: height } = canvas;
    c.clearRect(0, 0, width, height);
    if (picture) {
      c.save();
      if (mirrored) c.transform(-1, 0, 0, 1, width, 0);
      c.drawImage(picture, 0, 0, width, height);
      c.restore();
    }
    this.drawLine(line, distance);
    for (const object of seen) this.drawTrail(object);
    for (const object of seen) this.drawBox(object);
  }

  private drawLine({ a, b }: Line, distance: number) {
    const { context: c, scale: s } = this;
    const path = () => {
      c.beginPath();
      c.moveTo(a.x * s, a.y * s);
      c.lineTo(b.x * s, b.y * s);
    };
    c.save();
    c.lineCap = 'round';
    path();
    c.lineWidth = 2 * distance * s;
    c.strokeStyle = 'rgb(255 255 255 / 0.22)';
    c.stroke();
    path();
    c.lineWidth = 5;
    c.strokeStyle = 'rgb(20 21 23 / 0.55)';
    c.stroke();
    path();
    c.lineWidth = 2.5;
    c.strokeStyle = LINE_COLOUR;
    c.stroke();
    c.restore();
  }

  private drawTrail({ group, trail }: Seen) {
    if (trail.length < 2) return;
    const { context: c, scale: s } = this;
    c.save();
    c.lineCap = 'round';
    c.lineWidth = 2;
    c.strokeStyle = this.look.colours[group];
    // the older, the fainter
    for (let i = 1; i < trail.length; i++) {
      c.globalAlpha = i / trail.length;
      c.beginPath();
      c.moveTo(trail[i - 1].x * s, trail[i - 1].y * s);
      c.lineTo(trail[i].x * s, trail[i].y * s);
      c.stroke();
    }
    const last = trail[trail.length - 1];
    c.globalAlpha = 1;
    c.fillStyle = this.look.colours[group];
    c.beginPath();
    c.arc(last.x * s, last.y * s, 3, 0, 2 * Math.PI);
    c.fill();
    c.restore();
  }

  /** A thin box until the object is counted; then a thick one, and a tick next to its name. */
  private drawBox({ group, box, counted }: Seen) {
    const { context: c, scale: s, look } = this;
    const [x1, y1, x2, y2] = box.map((v) => v * s);
    c.save();
    c.strokeStyle = look.colours[group];
    c.lineWidth = counted ? 3 : 1.25;
    c.strokeRect(x1, y1, x2 - x1, y2 - y1);
    const label = counted ? `✓ ${look.names[group]}` : look.names[group];
    c.font = `${counted ? 600 : 500} 11px ${getComputedStyle(this.canvas).fontFamily}`;
    const width = c.measureText(label).width + 8;
    const top = y1 >= 16 ? y1 - 16 : y1;
    const left = Math.max(0, Math.min(x1 - c.lineWidth / 2, this.canvas.clientWidth - width));
    c.fillStyle = counted ? look.colours[group] : 'rgb(20 21 23 / 0.7)';
    c.fillRect(left, top, width, 16);
    c.fillStyle = counted ? DARK : '#ffffff';
    c.textBaseline = 'middle';
    c.fillText(label, left + 4, top + 8.5);
    c.restore();
  }
}
