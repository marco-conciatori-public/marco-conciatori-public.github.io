// The detector of the visitor's camera and video, in a thread of its own so that the page stays smooth. ONNX Runtime Web
// runs the model on the visitor's processor (WebAssembly); pictures come from the page and nothing goes anywhere else.

import * as ort from 'onnxruntime-web/wasm';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { FILL, readOutput, SIZE, toInput, type Detection } from './yolox.ts';

export type Request =
  | { type: 'load'; model: string; groups: number[][] } // the classes of each group
  | { type: 'detect'; picture: ImageBitmap; threshold: number };
export type Reply =
  | { type: 'ready' }
  | { type: 'found'; detections: Detection[]; picture: ImageBitmap } // the picture comes back, to be shown
  | { type: 'failed'; reason: string };

// More threads need HTTP headers that GitHub Pages can't send.
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm };

const canvas = new OffscreenCanvas(SIZE, SIZE);
const context = canvas.getContext('2d', { willReadFrequently: true })!;
const input = new Float32Array(3 * SIZE * SIZE);
const groupOf = new Int8Array(80).fill(-1);
let session: ort.InferenceSession;

const reply = (message: Reply, transfer: Transferable[] = []) => postMessage(message, { transfer });

async function load(model: string, groups: number[][]) {
  groups.forEach((classes, group) => classes.forEach((c) => (groupOf[c] = group)));
  session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  reply({ type: 'ready' });
}

async function detect(picture: ImageBitmap, threshold: number) {
  const scale = Math.min(SIZE / picture.width, SIZE / picture.height);
  context.fillStyle = `rgb(${FILL} ${FILL} ${FILL})`;
  context.fillRect(0, 0, SIZE, SIZE);
  context.drawImage(picture, 0, 0, picture.width * scale, picture.height * scale);
  toInput(context.getImageData(0, 0, SIZE, SIZE), input);
  const tensor = new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]);
  const results = await session.run({ [session.inputNames[0]]: tensor });
  const output = results[session.outputNames[0]].data as Float32Array;
  reply({ type: 'found', detections: readOutput(output, groupOf, threshold, scale), picture }, [picture]);
}

self.addEventListener('message', async ({ data }: MessageEvent<Request>) => {
  try {
    if (data.type === 'load') await load(data.model, data.groups);
    else await detect(data.picture, data.threshold);
  } catch (error) {
    reply({ type: 'failed', reason: String(error) });
  }
});
