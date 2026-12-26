// A video of the visitor's own, read from their device and never sent anywhere. The detector looks at ten pictures a
// second of it, once; what it found becomes a clip like those made offline by tools/visitor-counting/, so the line can
// then be moved, and the whole video counted again, without waiting.

import type { Clip, Tracks } from './clip.ts';
import type { Box, Sighting } from './count.ts';
import { Detector, type DetectorSetting } from './detector.ts';
import { Tracker, type Tracked } from './tracker.ts';
import type { Detection } from './yolox.ts';

export const PER_SECOND = 10; // pictures the detector looks at
const LONGEST = 120; // seconds of the video, from its start; the demo's introduction says it too
const BETWEEN = 3; // positions per picture looked at: the boxes in between are filled in, so that they move smoothly
const GAP = 3; // pictures: an object missed for less than this is filled in too
const LONG_SIDE = 1280; // of the clip, in pixels: the counting rule's 40 pixels are for frames of about this size
const NUDGE = 0.002; // seconds past the start of a frame, away from the rounding at its border

/** Waits for the video to say it's done with something. */
function until(video: HTMLVideoElement, event: 'loadedmetadata' | 'seeked') {
  return new Promise<void>((resolve, reject) => {
    const stop = new AbortController();
    const { signal } = stop;
    video.addEventListener(event, () => (stop.abort(), resolve()), { signal });
    video.addEventListener('error', () => (stop.abort(), reject(new UnreadableVideo())), { signal });
  });
}

/** The browser can't play the file. */
export class UnreadableVideo extends Error {}

export class OwnVideo {
  readonly url: string;
  /** How much of it is looked at, and whether that is all of it. */
  seconds = 0;
  whole = true;

  private width = 0;
  private height = 0;
  private detector: Detector | null = null;
  private seen: Detection[][] = []; // in each picture looked at
  private stopped = false;
  private cancelled = false;

  constructor(
    private video: HTMLVideoElement,
    file: File,
    private setting: DetectorSetting & { confidences: number[] },
  ) {
    this.url = URL.createObjectURL(file);
  }

  async open() {
    const { video } = this;
    video.src = this.url;
    await until(video, 'loadedmetadata');
    if (this.cancelled) return;
    if (!video.videoWidth) throw new UnreadableVideo(); // only its sound can be played
    // iPhones read a video's pictures only once it has played
    await video.play().catch(() => {});
    video.pause();
    if (this.cancelled) return;
    if (!Number.isFinite(video.duration)) {
      // some recorders don't write how long it is: the browser finds out by going to the end
      video.currentTime = Number.MAX_SAFE_INTEGER;
      await until(video, 'seeked');
    }
    const scale = LONG_SIDE / Math.max(video.videoWidth, video.videoHeight);
    this.width = Math.round(video.videoWidth * scale);
    this.height = Math.round(video.videoHeight * scale);
    this.seconds = Math.min(LONGEST, video.duration);
    this.whole = video.duration <= LONGEST;
  }

  async loadDetector() {
    this.detector = new Detector();
    await this.detector.load(this.setting);
  }

  /** Goes through the video, telling at every picture what was found in it (in the clip's pixels) and how far it is. */
  async look(onPicture: (picture: ImageBitmap, found: Detection[], done: number) => void) {
    const pictures = Math.max(2, Math.floor(this.seconds * PER_SECOND));
    const least = Math.min(...this.setting.confidences);
    let next = this.grab(0);
    for (let i = 0; i < pictures; i++) {
      const picture = await next;
      if (this.cancelled) return;
      if (this.stopped && i >= 2) {
        picture.close();
        this.seconds = i / PER_SECOND;
        this.whole = false;
        break;
      }
      if (i + 1 < pictures) {
        next = this.grab(i + 1); // while the detector works on this one
        next.catch(() => {}); // dealt with at the next round
      }
      const { detections, picture: back } = await this.detector!.detect(picture, least);
      const scale = this.width / back.width;
      for (const d of detections) d.box = d.box.map((v) => v * scale) as Box;
      this.seen.push(detections);
      onPicture(back, detections, (i + 1) / pictures);
      back.close();
    }
    this.detector!.close();
  }

  /** Enough: keep what was looked at so far. */
  stop() {
    this.stopped = true;
  }

  /** Leaves it, and lets go of the file. */
  cancel() {
    this.cancelled = true;
    this.detector?.close();
    URL.revokeObjectURL(this.url);
  }

  /** What was seen up to here. */
  toClip(): Clip {
    const frames = Math.max(1, this.seen.length - 1) * BETWEEN + 1;
    return {
      width: this.width,
      height: this.height,
      fps: PER_SECOND * BETWEEN,
      frames,
      byConfidence: new Map(this.setting.confidences.map((c) => [c, follow(this.seen, c, frames)])),
    };
  }

  private async grab(i: number): Promise<ImageBitmap> {
    const { video } = this;
    video.currentTime = Math.min(i / PER_SECOND + NUDGE, video.duration - NUDGE);
    await until(video, 'seeked');
    return createImageBitmap(video);
  }
}

/** Joins what was found in each picture into tracks, one per object, with a position in every frame. */
function follow(seen: Detection[][], confidence: number, frames: number): Tracks {
  const tracker = new Tracker(1);
  const paths = new Map<Tracked, { picture: number; box: Box }[]>();
  seen.forEach((found, picture) => {
    const sure = found.filter((d) => d.score >= confidence);
    for (const object of tracker.update(sure, (picture * 1000) / PER_SECOND)) {
      if (!paths.has(object)) paths.set(object, []);
      paths.get(object)!.push({ picture, box: object.box });
    }
  });

  const byFrame: Tracks['byFrame'] = Array.from({ length: frames }, () => []);
  const tracks: Sighting[][] = [];
  for (const [{ group }, path] of paths) {
    if (path.length < 2) continue; // something seen only once is often a mistake
    const sightings: Sighting[] = [];
    const add = (frame: number, box: Box) => {
      byFrame[frame].push({ track: tracks.length, at: sightings.length });
      sightings.push({ frame, group, box });
    };
    path.forEach(({ picture, box }, i) => {
      const before = path[i - 1];
      if (before && picture - before.picture <= GAP) {
        const steps = (picture - before.picture) * BETWEEN;
        for (let k = 1; k < steps; k++) {
          add(before.picture * BETWEEN + k, box.map((v, j) => before.box[j] + ((v - before.box[j]) * k) / steps) as Box);
        }
      }
      add(picture * BETWEEN, box);
    });
    tracks.push(sightings);
  }
  return { tracks, byFrame };
}
