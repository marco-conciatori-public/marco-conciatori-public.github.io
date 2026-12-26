// The page's side of the detector: starts its thread (detector.worker.ts), hands it pictures, gives back what it found.
// Used on the visitor's camera (live.ts) and on their video (own-video.ts).

import type { Reply, Request } from './detector.worker.ts';
import type { Detection } from './yolox.ts';

export interface DetectorSetting {
  model: string;
  groups: number[][]; // the classes of each group
}

export class Detector {
  private worker = new Worker(new URL('./detector.worker.ts', import.meta.url), { type: 'module' });

  static get possible(): boolean {
    return 'OffscreenCanvas' in window && 'createImageBitmap' in window;
  }

  /** Downloads the model and gets it ready. */
  async load({ model, groups }: DetectorSetting) {
    await this.ask({ type: 'load', model, groups }, 'ready');
  }

  /** One picture at a time. The picture is lent to the detector, and comes back with what was found in it. */
  detect(picture: ImageBitmap, threshold: number): Promise<{ detections: Detection[]; picture: ImageBitmap }> {
    return this.ask({ type: 'detect', picture, threshold }, 'found', [picture]);
  }

  /** Whatever it was asked for never comes. */
  close() {
    this.worker.terminate();
  }

  private ask<T extends Reply['type']>(request: Request, expected: T, transfer: Transferable[] = []) {
    const { worker } = this;
    return new Promise<Extract<Reply, { type: T }>>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<Reply>) => {
        if (data.type === expected) resolve(data as Extract<Reply, { type: T }>);
        else reject(new Error(data.type === 'failed' ? data.reason : `unexpected reply: ${data.type}`));
      };
      worker.onerror = (event) => reject(new Error(event.message || 'the detector could not be loaded'));
      worker.postMessage(request, transfer);
    });
  }
}
