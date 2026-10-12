/** Paint sign and media atlases outside the main thread. */
import {
  paintSignMediaAtlas,
  type SignMediaAtlasSize,
  type SignMediaWorkerResponse,
} from './signMedia';
import {
  paintSignAtlas,
  SIGN_ATLAS_HEIGHT,
  SIGN_ATLAS_WIDTH,
} from './signAtlas';

self.onmessage = (event: MessageEvent<unknown>): void => {
  const data = event.data;
  let bitmap: ImageBitmap | null = null;
  let signBitmap: ImageBitmap | null = null;

  try {
    if (data === null || typeof data !== 'object') {
      throw new Error('SKYRIVER_SIGN_MEDIA_INVALID_WORKER_REQUEST');
    }
    const rawType = 'type' in data ? data.type : undefined;
    if (rawType !== 'boot' && rawType !== 'media') {
      throw new Error('SKYRIVER_SIGN_MEDIA_INVALID_WORKER_REQUEST');
    }
    const rawSize = 'size' in data ? data.size : undefined;
    if (rawSize !== 1024 && rawSize !== 2048) {
      throw new Error('SKYRIVER_SIGN_MEDIA_INVALID_WORKER_REQUEST');
    }
    const size: SignMediaAtlasSize = rawSize;

    if (rawType === 'boot') {
      const signCanvas = new OffscreenCanvas(SIGN_ATLAS_WIDTH, SIGN_ATLAS_HEIGHT);
      paintSignAtlas(signCanvas);
      signBitmap = signCanvas.transferToImageBitmap();

      const mediaCanvas = new OffscreenCanvas(size, size);
      paintSignMediaAtlas(mediaCanvas, size);
      bitmap = mediaCanvas.transferToImageBitmap();

      const response: SignMediaWorkerResponse = {
        status: 'success',
        type: 'boot',
        bitmap,
        signBitmap,
      };
      self.postMessage(response, { transfer: [bitmap, signBitmap] });
    } else {
      const mediaCanvas = new OffscreenCanvas(size, size);
      paintSignMediaAtlas(mediaCanvas, size);
      bitmap = mediaCanvas.transferToImageBitmap();

      const response: SignMediaWorkerResponse = {
        status: 'success',
        type: 'media',
        bitmap,
      };
      self.postMessage(response, { transfer: [bitmap] });
    }
  } catch (error: unknown) {
    try {
      bitmap?.close();
    } catch {
      // Ignore close failure.
    }
    try {
      signBitmap?.close();
    } catch {
      // Ignore close failure.
    }
    const response: SignMediaWorkerResponse = {
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
    };
    self.postMessage(response);
  }
};
