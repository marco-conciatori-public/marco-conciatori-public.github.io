// The counting rule of Marco's video_object_count, i.e. of the ObjectCounter it uses (Ultralytics 8.2.0): an object is
// counted once, the first time its box's centre comes closer to the line than a set distance (40 pixels). It doesn't
// have to cross it. The object must have been seen at least once before.
//
// The project's line is always vertical; here it can have any angle. The direction comes from the side of the line the
// object was on. The original works it out from the left edge of the box, which is the same except for an object that
// jumps by more than half its width between two sightings: it gets those the wrong way round. (The project adds the two
// directions up, so its totals don't change.) Checked against the original's code on 351 vertical lines: same objects,
// counted at the same frames. Coordinates are pixels of the frames the detector saw.

export interface Point {
  x: number;
  y: number;
}

export interface Line {
  a: Point;
  b: Point;
}

export type Box = [x1: number, y1: number, x2: number, y2: number];

/** An object in one frame. */
export interface Sighting {
  frame: number;
  group: number; // people, bicycles, ...: its place in the list of groups
  box: Box;
}

/** 0: it came from the left of the line (looking at it with `a` on top), 1: from the right. */
export type Side = 0 | 1;

export interface Count {
  track: number;
  frame: number;
  group: number;
  from: Side;
}

export function centreOf([x1, y1, x2, y2]: Box): Point {
  return { x: (x1 + x2) / 2, y: (y1 + y2) / 2 };
}

export function distanceToLine(p: Point, { a, b }: Line): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const t = length2 ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

export function sideOf(p: Point, { a, b }: Line): Side {
  return (b.y - a.y) * (p.x - a.x) - (b.x - a.x) * (p.y - a.y) < 0 ? 0 : 1;
}

/** Follows one object, a position at a time, and says when it's counted. */
export class ObjectCounter {
  private previous: Point | null = null;
  counted = false;

  /** The side it came from, the one time it's counted; otherwise null. */
  step(centre: Point, line: Line, distance: number): Side | null {
    const { previous } = this;
    this.previous = centre;
    if (this.counted || !previous || distanceToLine(centre, line) >= distance) return null;
    this.counted = true;
    return sideOf(previous, line);
  }
}

/** Every object counted in a clip, in order of time. A track is all the sightings of one object. */
export function countTracks(tracks: Sighting[][], line: Line, distance: number): Count[] {
  const counts: Count[] = [];
  tracks.forEach((track, index) => {
    const counter = new ObjectCounter();
    for (const { frame, group, box } of track) {
      const from = counter.step(centreOf(box), line, distance);
      if (from === null) continue;
      counts.push({ track: index, frame, group, from });
      break;
    }
  });
  return counts.sort((p, q) => p.frame - q.frame);
}
