// Following objects from one picture to the next in the camera mode. Much simpler than the project's tracker (BoT-SORT),
// but with the same consequence: an object out of sight for more than a second comes back as a new one, and counts again.

import { centreOf, ObjectCounter, type Box, type Point } from './count.ts';
import { overlap, type Detection } from './yolox.ts';

const MEMORY = 1000; // milliseconds an object is remembered while out of sight, as in the project
const LEAST_OVERLAP = 0.2; // with where it was expected to be
const REACH = 0.6; // or how far it can be from there, as a share of its size

export interface Tracked {
  group: number;
  box: Box;
  trail: Point[];
  counter: ObjectCounter;
  sightings: number;
  seen: number; // when, in milliseconds
  speed: Point; // of its centre, in pixels per millisecond
}

function shifted([x1, y1, x2, y2]: Box, dx: number, dy: number): Box {
  return [x1 + dx, y1 + dy, x2 + dx, y2 + dy];
}

export class Tracker {
  private tracks: Tracked[] = [];

  constructor(private trailLength: number) {}

  /** Takes what was found in a picture taken at `now`; gives back the objects in it, new ones included. */
  update(detections: Detection[], now: number): Tracked[] {
    this.tracks = this.tracks.filter((t) => now - t.seen <= MEMORY);

    // every plausible pair, the best first; each side is used once
    const pairs: { track: Tracked; detection: Detection; fit: number }[] = [];
    for (const track of this.tracks) {
      const time = now - track.seen;
      const expected = shifted(track.box, track.speed.x * time, track.speed.y * time);
      const size = Math.hypot(expected[2] - expected[0], expected[3] - expected[1]);
      for (const detection of detections) {
        if (detection.group !== track.group) continue;
        const shared = overlap(expected, detection.box);
        const [p, q] = [centreOf(expected), centreOf(detection.box)];
        const gap = Math.hypot(p.x - q.x, p.y - q.y) / size;
        if (shared >= LEAST_OVERLAP || gap <= REACH / 2) pairs.push({ track, detection, fit: shared - gap });
      }
    }
    pairs.sort((p, q) => q.fit - p.fit);
    const usedTracks = new Set<Tracked>();
    const usedDetections = new Set<Detection>();
    for (const { track, detection } of pairs) {
      if (usedTracks.has(track) || usedDetections.has(detection)) continue;
      usedTracks.add(track);
      usedDetections.add(detection);
      this.move(track, detection.box, now);
    }

    for (const { group, box } of detections.filter((d) => !usedDetections.has(d))) {
      const track: Tracked = {
        group,
        box,
        trail: [centreOf(box)],
        counter: new ObjectCounter(),
        sightings: 1,
        seen: now,
        speed: { x: 0, y: 0 },
      };
      this.tracks.push(track);
      usedTracks.add(track);
    }
    return [...usedTracks];
  }

  /** Every object counts again from here. */
  recount() {
    for (const track of this.tracks) track.counter = new ObjectCounter();
  }

  private move(track: Tracked, box: Box, now: number) {
    const [from, to] = [centreOf(track.box), centreOf(box)];
    const time = Math.max(1, now - track.seen);
    // half the new speed and half the old one: single boxes jitter
    track.speed = {
      x: (track.speed.x + (to.x - from.x) / time) / 2,
      y: (track.speed.y + (to.y - from.y) / time) / 2,
    };
    track.box = box;
    track.seen = now;
    track.sightings++;
    track.trail.push(to);
    if (track.trail.length > this.trailLength) track.trail.shift();
  }
}
