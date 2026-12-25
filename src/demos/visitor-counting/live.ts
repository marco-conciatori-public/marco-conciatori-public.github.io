// The camera mode: the visitor's camera, the detector (detector.worker.ts), the tracker and the project's counting
// rule, picture after picture. Nothing is recorded, and no picture leaves the browser.

import { centreOf, type Line, type Side } from './count.ts';
import type { Reply, Request } from './detector.worker.ts';
import type { Seen } from './overlay.ts';
import { Tracker } from './tracker.ts';
import type { Detection } from './yolox.ts';

const WIDTH = 640; // asked of the camera; the project's 40 pixels around the line are for a picture of this kind
const PATIENCE = 20; // pictures over which the speed is averaged

export interface LiveSetting {
  model: string;
  groups: number[][];
  trail: number;
}

export interface LiveView {
  picture: ImageBitmap; // the one the detector looked at: the live video is already further on
  mirrored: boolean;
  seen: Seen[];
  counts: { group: number; from: Side }[];
  perSecond: number;
}

export class LiveCounter {
  line!: Line; // in pixels of the camera's picture, as shown (mirrored if it's the front camera)
  confidence = 0.5;
  distance = 40;
  onView: (view: LiveView) => void = () => {};
  onFailure: (reason: string) => void = () => {};
  paused = false;

  private stream: MediaStream | null = null;
  private worker: Worker | null = null;
  private tracker: Tracker;
  private counts: LiveView['counts'] = [];
  private times: number[] = [];
  private mirrored = true;
  private fresh = false; // the video has a picture the detector hasn't had yet
  private onFresh: () => void = () => {};
  private running = false;

  constructor(
    private video: HTMLVideoElement,
    private setting: LiveSetting,
  ) {
    this.tracker = new Tracker(setting.trail);
  }

  static get possible(): boolean {
    return Boolean(navigator.mediaDevices?.getUserMedia) && 'OffscreenCanvas' in window && 'createImageBitmap' in window;
  }

  get size(): { width: number; height: number } {
    return { width: this.video.videoWidth, height: this.video.videoHeight };
  }

  /** Asks for the camera: on a phone, the one on the back. */
  async openCamera() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { width: { ideal: WIDTH }, facingMode: { ideal: 'environment' } },
    });
    const [track] = this.stream.getVideoTracks();
    track.addEventListener('ended', () => this.onFailure('The camera was disconnected.'));
    // a camera facing the visitor is shown as a mirror, as they expect
    this.mirrored = track.getSettings().facingMode !== 'environment';
    this.video.srcObject = this.stream;
    await this.video.play();
  }

  /** Downloads the detector and starts it. */
  async loadDetector() {
    this.worker = new Worker(new URL('./detector.worker.ts', import.meta.url), { type: 'module' });
    await this.ask({ type: 'load', model: this.setting.model, groups: this.setting.groups }, 'ready');
  }

  run() {
    this.running = true;
    this.watchVideo();
    void this.loop().catch((error) => {
      if (!this.running) return; // stopped while a picture was on its way
      console.error(error);
      this.onFailure('The detector stopped working in this browser.');
    });
  }

  stop() {
    this.running = false;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.worker?.terminate();
    this.worker = null;
  }

  /** Forgets the counts; whoever is in the picture can count again. */
  recount() {
    this.counts = [];
    this.tracker.recount();
  }

  private ask<T extends Reply['type']>(request: Request, expected: T, transfer: Transferable[] = []) {
    const worker = this.worker!;
    return new Promise<Extract<Reply, { type: T }>>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (data.type === expected) resolve(data as Extract<Reply, { type: T }>);
        else reject(new Error(data.type === 'failed' ? data.reason : `unexpected reply: ${data.type}`));
      };
      worker.onerror = (event) => reject(new Error(event.message || 'the detector could not be loaded'));
      worker.postMessage(request, transfer);
    });
  }

  /** Notes when the camera has given a new picture. */
  private watchVideo() {
    const { video } = this;
    const next = () => {
      if (!this.running) return;
      this.fresh = true;
      this.onFresh();
      if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(next);
      else requestAnimationFrame(next);
    };
    next();
  }

  /** Waits for a new picture, unless there is one already. */
  private async nextPicture() {
    if (this.paused || document.hidden) await new Promise((resolve) => setTimeout(resolve, 200));
    else if (!this.fresh) await new Promise<void>((resolve) => (this.onFresh = resolve));
  }

  private async loop() {
    while (this.running) {
      await this.nextPicture();
      if (!this.running || this.paused || document.hidden || !this.video.videoWidth) continue;
      this.fresh = false;
      const now = performance.now();
      const picture = await createImageBitmap(this.video);
      if (!this.running) return picture.close();
      const found = await this.ask({ type: 'detect', picture, threshold: this.confidence }, 'found', [picture]);
      if (!this.running) return found.picture.close();
      this.times.push(now);
      if (this.times.length > PATIENCE) this.times.shift();
      this.show(found.detections, found.picture, now);
      found.picture.close();
    }
  }

  private show(detections: Detection[], picture: ImageBitmap, now: number) {
    const { width } = this.size;
    if (this.mirrored) {
      for (const d of detections) d.box = [width - d.box[2], d.box[1], width - d.box[0], d.box[3]];
    }
    const present = this.tracker.update(detections, now);
    for (const { group, box, counter } of present) {
      const from = counter.step(centreOf(box), this.line, this.distance);
      if (from !== null) this.counts.push({ group, from });
    }
    const { times } = this;
    const perSecond = times.length > 1 ? (1000 * (times.length - 1)) / (times[times.length - 1] - times[0]) : 0;
    this.onView({
      picture,
      mirrored: this.mirrored,
      // something seen only once is often a mistake
      seen: present
        .filter((t) => t.sightings > 1)
        .map(({ group, box, trail, counter }) => ({ group, box, trail, counted: counter.counted })),
      counts: this.counts,
      perSecond,
    });
  }
}
