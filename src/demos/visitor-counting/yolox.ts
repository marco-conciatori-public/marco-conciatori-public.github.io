// Reading what YOLOX-Nano says (Megvii, Apache 2.0; its official ONNX file). The picture goes in scaled to fit a
// 416-pixel square, the rest filled with grey, as numbers from 0 to 255 in blue, green, red order. Out come 3,549
// guesses, one per cell of three grids laid over the square: a box, how likely there is something in it, and how likely
// each of COCO's 80 classes is.

import type { Box } from './count.ts';

export const SIZE = 416;
export const FILL = 114;
const STRIDES = [8, 16, 32]; // the cells' sizes, in pixels
const VALUES = 85; // numbers per guess: 4 for the box, 1 for "something", 80 classes
const OVERLAP = 0.5; // two boxes of the same group sharing more than this are the same object

export interface Detection {
  group: number;
  score: number;
  box: Box;
}

/** The canvas's pixels as the model wants them. */
export function toInput({ data }: ImageData, input: Float32Array) {
  const plane = SIZE * SIZE;
  for (let i = 0; i < plane; i++) {
    input[i] = data[4 * i + 2];
    input[plane + i] = data[4 * i + 1];
    input[2 * plane + i] = data[4 * i];
  }
}

export function overlap(p: Box, q: Box): number {
  const w = Math.min(p[2], q[2]) - Math.max(p[0], q[0]);
  const h = Math.min(p[3], q[3]) - Math.max(p[1], q[1]);
  if (w <= 0 || h <= 0) return 0;
  const area = ([x1, y1, x2, y2]: Box) => (x2 - x1) * (y2 - y1);
  return (w * h) / (area(p) + area(q) - w * h);
}

/**
 * The objects found, in pixels of the original picture, which was scaled by `scale`. `groupOf` gives each class its
 * group, or -1 if it isn't looked for.
 */
export function readOutput(output: Float32Array, groupOf: Int8Array, threshold: number, scale: number): Detection[] {
  const found: Detection[] = [];
  let at = 0;
  for (const stride of STRIDES) {
    const cells = SIZE / stride;
    for (let row = 0; row < cells; row++) {
      for (let column = 0; column < cells; column++, at += VALUES) {
        const something = output[at + 4];
        if (something < threshold) continue; // the classes can only lower it
        let best = 0;
        for (let c = 1; c < groupOf.length; c++) if (output[at + 5 + c] > output[at + 5 + best]) best = c;
        const score = something * output[at + 5 + best];
        if (score < threshold || groupOf[best] < 0) continue;
        const x = ((output[at] + column) * stride) / scale;
        const y = ((output[at + 1] + row) * stride) / scale;
        const w = (Math.exp(output[at + 2]) * stride) / scale;
        const h = (Math.exp(output[at + 3]) * stride) / scale;
        found.push({ group: groupOf[best], score, box: [x - w / 2, y - h / 2, x + w / 2, y + h / 2] });
      }
    }
  }
  // the surest first; the others are dropped if they are the same object
  found.sort((p, q) => q.score - p.score);
  const kept: Detection[] = [];
  for (const d of found) {
    if (kept.every((k) => k.group !== d.group || overlap(k.box, d.box) < OVERLAP)) kept.push(d);
  }
  return kept;
}
