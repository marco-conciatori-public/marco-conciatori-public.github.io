// The visitor counting demo: a clip plays with what the detector saw drawn on it, and the visitor places the line that
// counts. The detections were computed offline (tools/visitor-counting/); the counting runs here, over the whole clip,
// every time the line moves. Ties together the page's controls (src/components/VisitorCountingDemo.astro), the clip, the
// line and the drawing.

import { loadClip, loadIndex, type Clip, type ClipInfo, type Index, type Tracks } from './clip.ts';
import { centreOf, countTracks, type Count, type Line } from './count.ts';
import { LineEditor } from './line-editor.ts';
import { Overlay, type Seen } from './overlay.ts';

// How many past positions the trail behind an object shows, as in the project's code.
const TRAIL = 30;

const list = new Intl.ListFormat('en', { type: 'conjunction' });

/** Colours of the groups, set in the component's CSS as --group-0, --group-1, ... */
function groupColours(root: HTMLElement, howMany: number): string[] {
  const style = getComputedStyle(root);
  return Array.from({ length: howMany }, (_, i) => style.getPropertyValue(`--group-${i}`).trim());
}

export class VisitorCountingDemo {
  private base: string;
  private index!: Index;
  private info!: ClipInfo;
  private clip!: Clip;
  private clips = new Map<string, Promise<Clip>>();
  private confidence = 0.5;
  private lines = new Map<string, Line>(); // where the visitor left the line in each clip, as fractions of the frame
  private counts: Count[] = [];
  private frame = 0;
  private overlay!: Overlay;
  private editor!: LineEditor;

  private video: HTMLVideoElement;
  private canvas: HTMLCanvasElement;
  private stage: HTMLElement;
  private seek: HTMLInputElement;
  private playButton: HTMLButtonElement;
  private inView = false;
  private wantsPlay = !matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private root: HTMLElement) {
    this.base = root.dataset.base!;
    this.video = this.find('video');
    this.canvas = this.find('canvas');
    this.stage = this.find('.stage');
    this.seek = this.find('.seek');
    this.playButton = this.find('.play');
  }

  private find<T extends HTMLElement>(selector: string): T {
    return this.root.querySelector<T>(selector)!;
  }

  async start() {
    this.index = await loadIndex(this.base);
    const { groups, confidences, clips } = this.index;
    this.overlay = new Overlay(this.canvas, {
      names: groups.map((g) => g.one),
      colours: groupColours(this.root, groups.length),
    });
    this.editor = new LineEditor(this.stage, (line) => {
      this.lines.set(this.info.name, line);
      this.recount();
    });

    this.makeChoices('.clips', clips.map((c) => c.label), 0, (i) => this.show(clips[i]));
    const middle = confidences.indexOf(this.confidence);
    this.makeChoices('.confidences', confidences.map((c) => `${c * 100}%`), middle, (i) => {
      this.confidence = confidences[i];
      this.recount();
    });
    this.listen();
    await this.show(clips[0]);
    this.root.classList.add('ready');
    this.find('.panel').hidden = false;
    this.find('.transport').hidden = false;
  }

  /** A row of buttons of which one is pressed. */
  private makeChoices(selector: string, labels: string[], chosen: number, choose: (i: number) => void) {
    const buttons = labels.map((label, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.setAttribute('aria-pressed', String(i === chosen));
      button.addEventListener('click', () => {
        buttons.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
        choose(i);
      });
      return button;
    });
    this.find(selector).replaceChildren(...buttons);
  }

  private listen() {
    const { video, seek, playButton } = this;
    playButton.addEventListener('click', () => {
      this.wantsPlay = video.paused;
      this.playOrPause();
    });
    for (const type of ['play', 'pause']) {
      video.addEventListener(type, () => {
        playButton.classList.toggle('playing', !video.paused);
        playButton.setAttribute('aria-label', video.paused ? 'Play' : 'Pause');
      });
    }
    seek.addEventListener('input', () => {
      this.wantsPlay = false;
      video.pause();
      // the middle of the frame, away from the rounding at its borders
      video.currentTime = (Number(seek.value) + 0.5) / this.clip.fps;
    });
    this.find('.reset').addEventListener('click', () => {
      this.lines.delete(this.info.name);
      this.placeLine();
      this.recount();
    });

    // Plays only while it can be seen.
    new IntersectionObserver(
      ([entry]) => {
        this.inView = entry.isIntersecting;
        this.playOrPause();
      },
      { threshold: 0.4 },
    ).observe(this.stage);
    new ResizeObserver(() => {
      if (!this.clip) return;
      this.overlay.resize(this.clip.width);
      this.draw();
    }).observe(this.stage);
    this.followVideo();
  }

  private playOrPause() {
    if (this.wantsPlay && this.inView) {
      // refused by some browsers in power-saving modes: the play button is there for that
      this.video.play().catch(() => {});
    } else {
      this.video.pause();
    }
  }

  /** Redraws at every new frame of the video, whether it's playing or was moved by the visitor. */
  private followVideo() {
    const { video } = this;
    const at = (time: number) => {
      if (!this.clip || video.dataset.clip !== this.info.name) return;
      const frame = Math.min(this.clip.frames - 1, Math.max(0, Math.floor(time * this.clip.fps + 0.01)));
      if (frame === this.frame) return;
      this.frame = frame;
      this.draw();
    };
    if ('requestVideoFrameCallback' in video) {
      const next = (_: number, { mediaTime }: VideoFrameCallbackMetadata) => {
        at(mediaTime);
        video.requestVideoFrameCallback(next);
      };
      video.requestVideoFrameCallback(next);
    } else {
      const next = () => {
        at((video as HTMLVideoElement).currentTime);
        requestAnimationFrame(next);
      };
      requestAnimationFrame(next);
    }
  }

  private async show(info: ClipInfo) {
    this.info = info;
    let loading = this.clips.get(info.name);
    if (!loading) {
      loading = loadClip(this.base, info.name);
      this.clips.set(info.name, loading);
      loading.catch(() => this.clips.delete(info.name)); // to try again at the next click
    }
    const clip = await loading;
    if (this.info !== info) return; // another clip was chosen meanwhile
    this.clip = clip;
    this.frame = 0;
    this.stage.style.aspectRatio = `${clip.width} / ${clip.height}`;
    this.video.poster = `${this.base}${info.name}.webp`;
    this.video.src = `${this.base}${info.name}.mp4`;
    this.video.dataset.clip = info.name;
    this.seek.max = String(clip.frames - 1);
    this.overlay.resize(clip.width);
    this.showCredit();
    this.makeRows();
    this.placeLine();
    this.recount();
    this.playOrPause();
  }

  private showCredit() {
    const { about, author, source, licence, licence_url, changes } = this.info;
    const link = (text: string, href: string) => {
      const a = document.createElement('a');
      a.href = href;
      a.target = '_blank';
      a.rel = 'noopener';
      a.append(text, Object.assign(document.createElement('span'), {
        className: 'sr-only',
        textContent: ' (opens in a new tab)',
      }));
      return a;
    };
    this.find('.credit').replaceChildren(
      `${about} `,
      link('Video', source),
      ` by ${author}, `,
      licence_url ? link(licence, licence_url) : licence,
      changes ? `; ${changes}.` : '.',
    );
  }

  private makeRows() {
    const rows = this.info.groups.map((group) => {
      const row = document.createElement('tr');
      const name = this.index.groups[group].many;
      row.innerHTML = '<th scope="row"></th><td></td><td></td><td class="total"></td>';
      row.style.setProperty('--group', `var(--group-${group})`);
      row.cells[0].textContent = name[0].toUpperCase() + name.slice(1);
      return row;
    });
    this.find('tbody').replaceChildren(...rows);
  }

  private get line(): Line {
    const [ax, ay, bx, by] = this.info.line;
    return this.lines.get(this.info.name) ?? { a: { x: ax, y: ay }, b: { x: bx, y: by } };
  }

  /** The line in the detector's pixels. */
  private get lineInFrame(): Line {
    const { width, height } = this.clip;
    const { a, b } = this.line;
    return { a: { x: a.x * width, y: a.y * height }, b: { x: b.x * width, y: b.y * height } };
  }

  private get tracks(): Tracks {
    return this.clip.byConfidence.get(this.confidence)!;
  }

  private placeLine() {
    this.editor.place(this.line);
  }

  private recount() {
    this.counts = countTracks(this.tracks.tracks, this.lineInFrame, this.index.line_distance);

    // the arrows in the table's head point across the line, whatever its angle
    const { a, b } = this.lineInFrame;
    const angle = Math.atan2(a.x - b.x, b.y - a.y);
    this.root.style.setProperty('--across', `${angle}rad`);

    this.find('.marks').replaceChildren(
      ...this.counts.map(({ frame, group }) => {
        const mark = document.createElement('span');
        mark.style.left = `${(frame / (this.clip.frames - 1)) * 100}%`;
        mark.style.background = `var(--group-${group})`;
        return mark;
      }),
    );
    const totals = this.info.groups
      .map((group) => ({ group, n: this.counts.filter((c) => c.group === group).length }))
      .filter(({ n }) => n)
      .map(({ group, n }) => `${n} ${this.index.groups[group][n === 1 ? 'one' : 'many']}`);
    this.find('.whole').textContent = totals.length
      ? `Whole clip: ${list.format(totals)}.`
      : 'Whole clip: nothing gets to the line.';
    this.draw();
  }

  private draw() {
    const { frame } = this;
    const { tracks, byFrame } = this.tracks;
    const soFar = this.counts.filter((c) => c.frame <= frame);
    const counted = new Set(soFar.map((c) => c.track));
    const seen: Seen[] = byFrame[frame].map(({ track, at }) => {
      const { group, box } = tracks[track][at];
      const trail = tracks[track].slice(Math.max(0, at + 1 - TRAIL), at + 1).map((s) => centreOf(s.box));
      return { group, box, trail, counted: counted.has(track) };
    });
    this.overlay.draw(seen, this.lineInFrame, this.index.line_distance);

    this.info.groups.forEach((group, i) => {
      const cells = this.find<HTMLTableSectionElement>('tbody').rows[i].cells;
      const from = [0, 1].map((side) => soFar.filter((c) => c.group === group && c.from === side).length);
      [from[0], from[1], from[0] + from[1]].forEach((n, k) => {
        if (cells[k + 1].textContent !== String(n)) cells[k + 1].textContent = String(n);
      });
    });
    this.seek.value = String(frame);
    this.seek.setAttribute('aria-valuetext', `${(frame / this.clip.fps).toFixed(1)} seconds`);
  }
}
