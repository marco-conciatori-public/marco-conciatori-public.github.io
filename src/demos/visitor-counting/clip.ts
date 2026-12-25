// The files made by tools/visitor-counting/export_clips.py: index.json (the clips and the counting settings) and, for
// each clip, a video, its first frame and what the detector and the tracker saw in it.

import type { Box, Sighting } from './count.ts';

export interface ClipInfo {
  name: string;
  label: string;
  about: string;
  groups: number[]; // what is looked for in it
  line: [ax: number, ay: number, bx: number, by: number]; // where the line starts, as fractions of the frame
  author: string;
  source: string;
  licence: string;
  licence_url?: string;
  changes: string;
}

export interface Index {
  groups: { one: string; many: string; classes: number[] }[]; // the classes are COCO's numbers
  confidences: number[];
  line_distance: number;
  clips: ClipInfo[];
}

interface ClipFile {
  width: number;
  height: number;
  fps: number;
  frames: number;
  // by confidence; a track is made of runs: group, first frame, then four numbers per consecutive frame
  tracks: Record<string, number[][][]>;
}

export interface Tracks {
  tracks: Sighting[][];
  /** For each frame, who is in it: the track, and the place of this sighting in it. */
  byFrame: { track: number; at: number }[][];
}

export interface Clip {
  width: number;
  height: number;
  fps: number;
  frames: number;
  byConfidence: Map<number, Tracks>;
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.json() as Promise<T>;
}

export const loadIndex = (base: string) => fetchJson<Index>(`${base}index.json`);

export async function loadClip(base: string, name: string): Promise<Clip> {
  const { width, height, fps, frames, tracks } = await fetchJson<ClipFile>(`${base}${name}.json`);
  const byConfidence = new Map(
    Object.entries(tracks).map(([confidence, list]) => [Number(confidence), decode(list, frames)]),
  );
  return { width, height, fps, frames, byConfidence };
}

function decode(list: number[][][], frames: number): Tracks {
  const byFrame: Tracks['byFrame'] = Array.from({ length: frames }, () => []);
  const tracks = list.map((runs, track) => {
    const sightings: Sighting[] = [];
    for (const [group, first, ...numbers] of runs) {
      for (let i = 0; i < numbers.length; i += 4) {
        const frame = first + i / 4;
        byFrame[frame].push({ track, at: sightings.length });
        sightings.push({ frame, group, box: numbers.slice(i, i + 4) as Box });
      }
    }
    return sightings;
  });
  return { tracks, byFrame };
}
