// The visitor counting demo: a clip plays with what the detector saw drawn on it, and the visitor places the line that
// counts. The detections were computed offline (tools/visitor-counting/); the counting runs here, over the whole clip,
// every time the line moves. The visitor can also use their own camera (live.ts) or a video of theirs (own-video.ts): a
// detector then runs in the browser. Ties together the page's controls (src/components/VisitorCountingDemo.astro), the
// clip or the camera, the line and the drawing.

import { loadClip, loadIndex, type Clip, type ClipInfo, type Index, type Tracks } from './clip.ts';
import { centreOf, countTracks, type Count, type Line, type Side } from './count.ts';
import { Detector } from './detector.ts';
import { LineEditor } from './line-editor.ts';
import { LiveCounter, type LiveView } from './live.ts';
import { Overlay, type Seen } from './overlay.ts';
import { OwnVideo, PER_SECOND, UnreadableVideo } from './own-video.ts';

// How many past positions the trail behind an object shows, as in the project's code.
const TRAIL = 30;

// In the place of a clip's name.
const CAMERA = 'camera';
const OWN = 'own';
const MIDDLE: ClipInfo['line'] = [0.5, 0.06, 0.5, 0.94]; // where the line starts in both

const SMALL_DETECTOR =
  'The detector here is a small one (YOLOX-Nano), less accurate than the project’s, and so is the tracker.';

/** What is on the stage; the component's CSS shows the parts of the page that go with it. */
type Mode = 'clip' | 'camera-intro' | 'camera' | 'video-intro' | 'analysis';

/** What the demo needs to know of a clip, or of the visitor's video once the detector has looked at it. */
type Showing = Pick<ClipInfo, 'name' | 'groups' | 'line'> & { part?: string };

const list = new Intl.ListFormat('en', { type: 'conjunction' });

/** Colours of the groups, set in the component's CSS as --group-0, --group-1, ... */
function groupColours(root: HTMLElement, howMany: number): string[] {
  const style = getComputedStyle(root);
  return Array.from({ length: howMany }, (_, i) => style.getPropertyValue(`--group-${i}`).trim());
}

export class VisitorCountingDemo {
  private base: string;
  private index!: Index;
  private mode: Mode = 'clip';
  private info!: Showing;
  private clip!: Clip;
  private clips = new Map<string, Promise<Clip>>();
  private confidence = 0.5;
  private lines = new Map<string, Line>(); // where the visitor left the line in each clip, as fractions of the frame
  private live: LiveCounter | null = null; // while the camera mode is chosen
  private analysis: OwnVideo | null = null; // while the detector looks at the visitor's video
  private own: { info: Showing; clip: Clip; url: string } | null = null; // the video, afterwards
  private turn = 0; // goes up whenever something else is chosen, so that what comes late is dropped
  private counts: Count[] = [];
  private frame = 0;
  private overlay!: Overlay;
  private editor!: LineEditor;

  private video: HTMLVideoElement;
  private camera: HTMLVideoElement;
  private canvas: HTMLCanvasElement;
  private stage: HTMLElement;
  private seek: HTMLInputElement;
  private playButton: HTMLButtonElement;
  private cameraButton?: HTMLButtonElement;
  private ownButton?: HTMLButtonElement;
  private inView = false;
  private wantsPlay = !matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor(private root: HTMLElement) {
    this.base = root.dataset.base!;
    this.video = this.find('.clip');
    this.camera = this.find('.camera');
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
      this.lines.set(this.source, line);
      this.recount();
    });

    const sources: { name: string; label: string; choose: () => void }[] = clips.map((clip) => ({
      name: clip.name,
      label: clip.label,
      choose: () => this.show(clip),
    }));
    if (LiveCounter.possible) sources.push({ name: CAMERA, label: 'Your camera', choose: () => this.offerCamera() });
    if (Detector.possible) sources.push({ name: OWN, label: 'Your video', choose: () => this.chooseOwn() });
    const buttons = this.makeChoices('.clips', sources.map((s) => s.label), 0, (i) => sources[i].choose());
    this.cameraButton = buttons[sources.findIndex((s) => s.name === CAMERA)];
    this.ownButton = buttons[sources.findIndex((s) => s.name === OWN)];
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
        this.press(button);
        choose(i);
      });
      return button;
    });
    this.find(selector).replaceChildren(...buttons);
    return buttons;
  }

  private press(button: HTMLButtonElement) {
    for (const b of button.parentElement!.children) b.setAttribute('aria-pressed', String(b === button));
  }

  private enter(mode: Mode) {
    this.mode = mode;
    this.root.dataset.mode = mode;
    // pressing them again does something else
    if (this.cameraButton) this.cameraButton.textContent = mode === 'camera' ? 'Stop camera' : 'Your camera';
    const onOwn = mode === 'analysis' || (mode === 'clip' && this.info?.name === OWN);
    if (this.ownButton) this.ownButton.textContent = onOwn ? 'Another video' : 'Your video';
  }

  /** Stops what is running of the visitor's: their camera, or the look at their video. */
  private leave() {
    this.turn++;
    this.live?.stop();
    this.live = null;
    this.analysis?.cancel();
    this.analysis = null;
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
      this.lines.delete(this.source);
      this.editor.place(this.line);
      this.recount();
    });
    this.find('.start').addEventListener('click', () => this.startCamera());
    this.camera.addEventListener('resize', () => {
      if (this.mode === 'camera' && this.live?.size.width) this.fitCamera();
    });
    const file = this.find<HTMLInputElement>('.file');
    this.find('.choose').addEventListener('click', () => file.click());
    file.addEventListener('change', () => {
      if (file.files?.[0]) void this.lookAt(file.files[0]);
      file.value = ''; // so that the same one can be chosen again
    });
    this.find('.stop').addEventListener('click', () => this.analysis?.stop());
    if (this.ownButton) this.listenToDrops(this.ownButton);

    // Plays only while it can be seen.
    new IntersectionObserver(
      ([entry]) => {
        this.inView = entry.isIntersecting;
        this.playOrPause();
        if (this.live) this.live.paused = !this.inView;
      },
      { threshold: 0.4 },
    ).observe(this.stage);
    new ResizeObserver(() => {
      if (!this.clip) return;
      this.overlay.resize(this.size.width);
      this.draw();
    }).observe(this.stage);
    this.followVideo();
  }

  /** A video can be dropped anywhere on the demo: next to it, the browser would leave the page to open the file. */
  private listenToDrops(ownButton: HTMLButtonElement) {
    const { root } = this;
    root.addEventListener('dragover', (event) => {
      if (!event.dataTransfer?.types.includes('Files')) return; // a piece of text, for example
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      root.classList.add('dropping');
    });
    root.addEventListener('dragleave', (event) => {
      if (!root.contains(event.relatedTarget as Node | null)) root.classList.remove('dropping');
    });
    root.addEventListener('drop', (event) => {
      root.classList.remove('dropping');
      const file = event.dataTransfer?.files[0];
      if (!file) return;
      event.preventDefault();
      this.press(ownButton);
      this.offerVideo();
      void this.lookAt(file);
    });
  }

  private playOrPause() {
    if (this.wantsPlay && this.inView && this.mode === 'clip') {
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
      if (!this.clip || this.mode !== 'clip' || video.dataset.clip !== this.info.name) return;
      const now = Math.max(0, Math.floor(time * this.clip.fps + 0.01));
      // past the part the detector looked at of the visitor's video: from the start again
      if (now > this.clip.frames + this.clip.fps / PER_SECOND && !video.paused) video.currentTime = 0;
      const frame = Math.min(this.clip.frames - 1, now);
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
    this.leave();
    this.enter('clip');
    const { turn } = this;
    let loading = this.clips.get(info.name);
    if (!loading) {
      loading = loadClip(this.base, info.name);
      this.clips.set(info.name, loading);
      loading.catch(() => this.clips.delete(info.name)); // to try again at the next click
    }
    const clip = await loading;
    if (this.turn !== turn) return; // something else was chosen meanwhile
    this.showCredit(info);
    this.present(info, clip, `${this.base}${info.name}.mp4`, `${this.base}${info.name}.webp`);
  }

  /** Puts a clip on the stage, from its start. */
  private present(info: Showing, clip: Clip, video: string, poster = '') {
    this.fit(info, clip);
    this.enter('clip');
    this.video.poster = poster;
    this.video.src = video;
    this.video.dataset.clip = info.name;
    this.seek.max = String(clip.frames - 1);
    this.recount();
    this.playOrPause();
  }

  /** Gets the stage, the table and the line ready for a clip. */
  private fit(info: Showing, clip: Clip) {
    this.info = info;
    this.clip = clip;
    this.frame = 0;
    this.stage.style.aspectRatio = `${clip.width} / ${clip.height}`;
    this.overlay.resize(clip.width);
    this.makeRows(info.groups);
    this.fillRows(info.groups, []);
    this.editor.place(this.line);
  }

  /** Shows what the camera or the visitor's video is for, before anything is asked of them or downloaded. */
  private offer(mode: 'camera-intro' | 'video-intro', message: string) {
    this.leave();
    this.enter(mode);
    this.video.pause();
    this.stage.style.aspectRatio = '4 / 3';
    const intro = this.find(`.${mode}`);
    intro.querySelector('button')!.disabled = false;
    intro.querySelector('.progress')!.textContent = message;
    this.makeRows(this.everyGroup);
    this.fillRows(this.everyGroup, []);
    this.find('.whole').textContent = '';
    this.turnArrows();
    this.draw();
  }

  // ---------- The camera ----------

  private offerCamera(message = '') {
    this.offer('camera-intro', message);
    this.live = new LiveCounter(this.camera, {
      model: `${this.base}yolox_nano.onnx`,
      groups: this.index.groups.map((g) => g.classes),
      trail: TRAIL,
    });
    this.find('.credit').textContent =
      `The picture stays on your device: nothing is recorded or sent. ${SMALL_DETECTOR}`;
  }

  private async startCamera() {
    const live = this.live!;
    const progress = this.find('.camera-intro .progress');
    const button = this.find<HTMLButtonElement>('.start');
    button.disabled = true;
    live.distance = this.index.line_distance;
    live.confidence = this.confidence;
    live.paused = !this.inView;
    live.onView = (view) => this.drawLive(view);
    live.onFailure = (reason) => this.offerCamera(reason);
    try {
      progress.textContent = 'Waiting for the camera…';
      await live.openCamera();
      if (this.live !== live) return live.stop(); // a clip was chosen meanwhile
      this.cameraButton!.textContent = 'Stop camera'; // it's on already
      progress.textContent = 'Loading the detector…';
      await live.loadDetector();
      if (this.live !== live) return live.stop();
    } catch (error) {
      if (this.live !== live) return live.stop();
      const refused = error instanceof DOMException && error.name === 'NotAllowedError';
      if (!refused) console.error(error);
      const missing = error instanceof DOMException && error.name === 'NotFoundError';
      this.offerCamera(
        refused
          ? 'The browser didn’t allow the camera.'
          : missing
            ? 'No camera was found.'
            : 'The camera or the detector could not start in this browser.',
      );
      return;
    }
    this.enter('camera');
    this.editor.place(this.line);
    this.fitCamera();
    live.run();
  }

  /** At the start, and when a phone is turned: the picture changes shape, so the counts start again. */
  private fitCamera() {
    const { width, height } = this.live!.size;
    this.stage.style.aspectRatio = `${width} / ${height}`;
    this.overlay.resize(width);
    this.recount();
  }

  private drawLive({ picture, mirrored, seen, counts, perSecond }: LiveView) {
    this.overlay.draw(seen, this.lineInFrame, this.index.line_distance, picture, mirrored);
    this.fillRows(this.everyGroup, counts);
    // a status line that changed at every picture would never let a screen reader finish
    const rate = perSecond < 4 ? 'a few' : `about ${Math.round(perSecond / 5) * 5}`;
    const speed = `The detector looks at ${rate} pictures a second.`;
    const whole = this.find('.whole');
    if (perSecond && whole.textContent !== speed) whole.textContent = speed;
  }

  // ---------- The visitor's video ----------

  /** Back to the video the detector has looked at; when it's on the stage already, a new one. */
  private chooseOwn() {
    if (!this.own || (this.mode === 'clip' && this.info === this.own.info)) return this.offerVideo();
    this.leave();
    this.presentOwn();
  }

  private offerVideo(message = '') {
    this.offer('video-intro', message);
    this.creditOwn();
  }

  private creditOwn() {
    this.find('.credit').textContent =
      `Your video stays on your device: nothing is sent. ${SMALL_DETECTOR} It looks at ${PER_SECOND} pictures a second; ` +
      'the boxes in between are filled in.';
  }

  private presentOwn() {
    const { info, clip, url } = this.own!;
    this.creditOwn();
    this.present(info, clip, url);
  }

  private async lookAt(file: File) {
    const { index } = this;
    const video = new OwnVideo(this.video, file, {
      model: `${this.base}yolox_nano.onnx`,
      groups: index.groups.map((g) => g.classes),
      confidences: index.confidences,
    });
    this.analysis = video;
    const progress = this.find('.video-intro .progress');
    this.find<HTMLButtonElement>('.choose').disabled = true;
    try {
      progress.textContent = 'Opening the video…';
      this.video.removeAttribute('poster');
      this.video.dataset.clip = OWN;
      await video.open();
      if (this.analysis !== video) return; // something else was chosen meanwhile
      progress.textContent = 'Loading the detector…';
      await video.loadDetector();
      if (this.analysis !== video) return;

      this.lines.delete(OWN);
      this.enter('analysis');
      const info: Showing = { name: OWN, groups: this.everyGroup, line: MIDDLE };
      this.fit(info, video.toClip());
      this.recount();
      const bar = this.find<HTMLProgressElement>('progress');
      const started = performance.now();
      bar.value = 0;
      this.find('.whole').textContent = 'The detector is looking at your video. You can place the line meanwhile.';
      await video.look((picture, found, done) => {
        const seen = found
          .filter((d) => d.score >= this.confidence)
          .map(({ group, box }) => ({ group, box, trail: [], counted: false }));
        this.overlay.draw(seen, this.lineInFrame, index.line_distance, picture);
        bar.value = done;
        this.sayTimeLeft(((performance.now() - started) / 1000) * (1 / done - 1), done);
      });
      if (this.analysis !== video) return;

      this.analysis = null;
      if (this.own) URL.revokeObjectURL(this.own.url);
      if (!video.whole) info.part = `The first ${Math.round(video.seconds)} seconds`;
      this.own = { info, clip: video.toClip(), url: video.url };
      this.presentOwn();
    } catch (error) {
      if (this.analysis !== video) return;
      const unreadable = error instanceof UnreadableVideo;
      if (!unreadable) console.error(error);
      this.offerVideo(
        unreadable ? 'This browser can’t play that video.' : 'The detector could not start in this browser.',
      );
    }
  }

  /** In steps, or a screen reader would never be done with it. */
  private sayTimeLeft(seconds: number, done: number) {
    if (done < 0.03) return; // too early to tell
    const rounded = Math.ceil(seconds / 10) * 10;
    const left = rounded >= 90 ? `about ${Math.round(rounded / 60)} minutes` : `about ${rounded} seconds`;
    const text = `The detector is looking at your video: ${left} to go. You can place the line meanwhile.`;
    const whole = this.find('.whole');
    if (whole.textContent !== text) whole.textContent = text;
  }

  // ---------- The page around it ----------

  private showCredit({ about, author, source, licence, licence_url, changes }: ClipInfo) {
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

  private makeRows(groups: number[]) {
    const rows = groups.map((group) => {
      const row = document.createElement('tr');
      const name = this.index.groups[group].many;
      row.innerHTML = '<th scope="row"></th><td></td><td></td><td class="total"></td>';
      row.style.setProperty('--group', `var(--group-${group})`);
      row.cells[0].textContent = name[0].toUpperCase() + name.slice(1);
      return row;
    });
    this.find('tbody').replaceChildren(...rows);
  }

  /** The numbers in the table: how many of each group came from each side. */
  private fillRows(groups: number[], counts: { group: number; from: Side }[]) {
    const { rows } = this.find<HTMLTableSectionElement>('tbody');
    groups.forEach((group, i) => {
      const from = [0, 1].map((side) => counts.filter((c) => c.group === group && c.from === side).length);
      [from[0], from[1], from[0] + from[1]].forEach((n, k) => {
        const cell = rows[i].cells[k + 1];
        if (cell.textContent !== String(n)) cell.textContent = String(n);
      });
    });
  }

  private get everyGroup(): number[] {
    return this.index.groups.map((_, i) => i);
  }

  /** What the line is for: a clip's name, the camera, or the visitor's video. */
  private get source(): string {
    if (this.mode === 'clip') return this.info.name;
    return this.live ? CAMERA : OWN;
  }

  private get size(): { width: number; height: number } {
    return this.live?.size.width ? this.live.size : this.clip;
  }

  private get line(): Line {
    const [ax, ay, bx, by] = this.mode === 'clip' ? this.info.line : MIDDLE;
    return this.lines.get(this.source) ?? { a: { x: ax, y: ay }, b: { x: bx, y: by } };
  }

  /** The line in the detector's pixels. */
  private get lineInFrame(): Line {
    const { width, height } = this.size;
    const { a, b } = this.line;
    return { a: { x: a.x * width, y: a.y * height }, b: { x: b.x * width, y: b.y * height } };
  }

  private get tracks(): Tracks {
    return this.clip.byConfidence.get(this.confidence)!;
  }

  /** The arrows in the table's head point across the line, whatever its angle. */
  private turnArrows() {
    const { a, b } = this.lineInFrame;
    this.root.style.setProperty('--across', `${Math.atan2(a.x - b.x, b.y - a.y)}rad`);
  }

  /** After the line or the confidence changed. */
  private recount() {
    this.turnArrows();
    if (this.live) {
      this.live.line = this.lineInFrame;
      this.live.confidence = this.confidence;
      this.live.recount();
      this.fillRows(this.everyGroup, []);
      return;
    }
    if (this.mode !== 'clip') return;
    this.counts = countTracks(this.tracks.tracks, this.lineInFrame, this.index.line_distance);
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
    this.find('.whole').textContent =
      `${this.info.part ?? 'Whole clip'}: ${totals.length ? list.format(totals) : 'nothing gets to the line'}.`;
    this.draw();
  }

  private draw() {
    // until the next picture of the camera, or of the visitor's video
    if (this.mode !== 'clip') return this.overlay.draw([], this.lineInFrame, this.index.line_distance);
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

    this.fillRows(this.info.groups, soFar);
    this.seek.value = String(frame);
    this.seek.setAttribute('aria-valuetext', `${(frame / this.clip.fps).toFixed(1)} seconds`);
  }
}
