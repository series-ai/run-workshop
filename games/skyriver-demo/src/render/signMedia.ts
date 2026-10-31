/**
 * @file signMedia.ts - R47 media layer definitions, ad atlas generation, and metadata.
 *
 * This file defines media categories, motion classes, ad metadata, and atlas drawing.
 */

import * as THREE from 'three';
import {
  installSignAtlasBitmap,
  SIGN_ATLAS_HEIGHT,
  SIGN_ATLAS_WIDTH,
} from './signAtlas';
import { getFrameTimeline } from '../diagnostics/frameTimeline';
import { drawCampaignFrame, drawCampaignHologram } from './signCampaignArt';

export const MEDIA_ATLAS_WIDTH = 2048;
export const MEDIA_ATLAS_HEIGHT = 2048;

export type SignMediaAtlasSize = 1024 | 2048;

/** The ten required advertising categories. */
export const MEDIA_CATEGORIES = [
  'food',
  'mood',
  'body_mods',
  'memory',
  'water',
  'insurance',
  'sleep',
  'air',
  'vat_protein',
  'loyalty',
] as const;

export type MediaCategory = typeof MEDIA_CATEGORIES[number];

/** Six motion classes plus static class. */
export const MEDIA_MOTION_CLASSES = [
  'static',
  'chase_border',
  'tube_accents',
  'wrapping_ticker',
  'frame_flip',
  'intensity_breathe',
  'quantized_sprites',
] as const;

export type MediaMotionClass = typeof MEDIA_MOTION_CLASSES[number];

export interface MediaFrameRect {
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

export interface MediaAdDefinition {
  readonly id: string;
  readonly category: MediaCategory;
  readonly brandName: string;
  readonly tagLine: string;
  readonly priceOrCountdown: string;
  readonly fakeLines: readonly string[];
  readonly markVariant: number;
  readonly silhouetteVariant: number;
}

export interface MediaAdMetadata {
  readonly id: string;
  readonly category: MediaCategory;
  readonly brandName: string;
  readonly tagLine: string;
  readonly priceOrCountdown: string;
  readonly frameCount: number;
  readonly frames: readonly MediaFrameRect[];
  readonly isVertical: boolean;
  readonly isHologram: boolean;
}

export interface SignMediaResolutionHandle {
  commit(): void;
  dispose(): void;
}

export interface SignMediaAtlas {
  readonly texture: THREE.Texture;
  readonly horizontalAds: readonly MediaAdMetadata[];
  readonly hologramAds: readonly MediaAdMetadata[];
  readonly allAds: readonly MediaAdMetadata[];
  readonly width: number;
  readonly height: number;
  prepareResolution(size: SignMediaAtlasSize, signal?: AbortSignal): Promise<SignMediaResolutionHandle>;
  dispose(): void;
}

export type SignMediaCanvas = HTMLCanvasElement | OffscreenCanvas;
export type SignMediaContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type SignMediaWorkerRequest =
  | { readonly type: 'boot'; readonly size: SignMediaAtlasSize }
  | { readonly type: 'media'; readonly size: SignMediaAtlasSize };

export type SignMediaWorkerResponse =
  | { readonly status: 'success'; readonly type: 'boot'; readonly bitmap: ImageBitmap; readonly signBitmap: ImageBitmap }
  | { readonly status: 'success'; readonly type: 'media'; readonly bitmap: ImageBitmap }
  | { readonly status: 'error'; readonly error: string };

/** Definitions for the ten categories of advertisements. */
export const AD_DEFINITIONS: readonly MediaAdDefinition[] = Object.freeze([
  {
    id: 'ad-food',
    category: 'food',
    brandName: 'SYNTH-RAMEN',
    tagLine: 'HOT BROTH 24H',
    priceOrCountdown: '450 CR',
    fakeLines: ['CAL 420 // SODIUM 12mg // AMINO-9', 'PURE VAT BROTH // NO SYNTH ODOR'],
    markVariant: 0,
    silhouetteVariant: 0,
  },
  {
    id: 'ad-mood',
    category: 'mood',
    brandName: 'NEURO-CALM',
    tagLine: 'SEROTONIN BURST',
    priceOrCountdown: '99.5 CR',
    fakeLines: ['DELTA RECEPTOR ACTIVE // ZERO CRASH', 'CLINICAL GRADE // RECEPTOR SYNC'],
    markVariant: 1,
    silhouetteVariant: 1,
  },
  {
    id: 'ad-body-mods',
    category: 'body_mods',
    brandName: 'KROM-OPTIX',
    tagLine: 'MARK IV CYBER-EYE',
    priceOrCountdown: '2,400 CR',
    fakeLines: ['OPTICAL ZOOM 120X // NIGHT GAIN', 'FULL NEURAL LINK // TITANIUM CASE'],
    markVariant: 2,
    silhouetteVariant: 2,
  },
  {
    id: 'ad-memory',
    category: 'memory',
    brandName: 'MNEMO-VAULT',
    tagLine: 'CRYSTAL BACKUP',
    priceOrCountdown: '00:14:59',
    fakeLines: ['1024 TB SECURE RECALL // ENCRYPTED', 'PREVENT SYNAPSE DECAY // BACKUP NOW'],
    markVariant: 3,
    silhouetteVariant: 3,
  },
  {
    id: 'ad-water',
    category: 'water',
    brandName: 'AQUA-VAPOR',
    tagLine: '99.9% PURE H2O',
    priceOrCountdown: '120 CR',
    fakeLines: ['TRIPLE CONDENSED // HEAVY METALS 0%', 'DEEP SKY RESERVOIR // CHILLED TANK'],
    markVariant: 4,
    silhouetteVariant: 4,
  },
  {
    id: 'ad-insurance',
    category: 'insurance',
    brandName: 'TRAUMA-AEGIS',
    tagLine: '60s MED-EVAC',
    priceOrCountdown: '340 CR/MO',
    fakeLines: ['AIR AMBULANCE DISPATCH // IMMEDIATE', 'FULL BODY RECONSTRUCTION INCLUDED'],
    markVariant: 5,
    silhouetteVariant: 5,
  },
  {
    id: 'ad-sleep',
    category: 'sleep',
    brandName: 'SOMNO-STASIS',
    tagLine: '8H SLEEP IN 8M',
    priceOrCountdown: '180 CR',
    fakeLines: ['DELTA WAVE INDUCTION // RAPID REPAIR', 'CYBER-STASIS CELL // SOUND ISOLATED'],
    markVariant: 6,
    silhouetteVariant: 6,
  },
  {
    id: 'ad-air',
    category: 'air',
    brandName: 'O2-SCRUBBED',
    tagLine: 'PURE SKY OXYGEN',
    priceOrCountdown: '85 CR',
    fakeLines: ['FILTER PARTICULATE PM0.1 // 100% O2', 'POCKET CANISTER // 48H COMPACT AIR'],
    markVariant: 7,
    silhouetteVariant: 7,
  },
  {
    id: 'ad-vat-protein',
    category: 'vat_protein',
    brandName: 'MYO-SYNTH',
    tagLine: 'GRADE-A PROTEIN',
    priceOrCountdown: '210 CR',
    fakeLines: ['50G PURE PEPTIDE // NO RESIDUE', 'CELLULAR CULTIVATION LOT 884'],
    markVariant: 8,
    silhouetteVariant: 8,
  },
  {
    id: 'ad-loyalty',
    category: 'loyalty',
    brandName: 'CITIZEN-PLUS',
    tagLine: 'TIER 7 STATUS',
    priceOrCountdown: '999,990 PT',
    fakeLines: ['FAST-TRACK SKYWAY // CORPO LOUNGE', 'UNRESTRICTED DISTRICT CROSSING'],
    markVariant: 9,
    silhouetteVariant: 9,
  },
]);

/**
 * Selects motion class and initial phase from a numerical seed.
 * Produces approximately forty percent static signs.
 * Distributes remaining sixty percent evenly across six animated classes.
 */
export function deriveMediaMotion(seed: number): { motionClass: number; phase: number } {
  const norm = ((seed % 1) + 1) % 1;
  const hash = Math.floor(norm * 10000);
  const phase = (hash % 1000) / 1000;
  // Forty percent static (hash % 10 < 4).
  if (hash % 10 < 4) {
    return { motionClass: 0, phase };
  }
  // Sixty percent divided among classes 1 through 6.
  const animatedClass = 1 + (Math.floor(hash / 10) % 6);
  return { motionClass: animatedClass, phase };
}

function rectFor(x: number, y: number, w: number, h: number): MediaFrameRect {
  return {
    u0: x / MEDIA_ATLAS_WIDTH,
    v0: 1 - (y + h) / MEDIA_ATLAS_HEIGHT,
    u1: (x + w) / MEDIA_ATLAS_WIDTH,
    v1: 1 - y / MEDIA_ATLAS_HEIGHT,
  };
}

export interface SignMediaLayout {
  readonly horizontalAds: readonly MediaAdMetadata[];
  readonly hologramAds: readonly MediaAdMetadata[];
  readonly allAds: readonly MediaAdMetadata[];
  readonly width: number;
  readonly height: number;
}

/** Derive the frame addresses without a browser texture. */
export function deriveSignMediaLayout(): SignMediaLayout {
  const horizontalAds = AD_DEFINITIONS.map((ad, i): MediaAdMetadata => ({
    id: ad.id + '-horiz', category: ad.category, brandName: ad.brandName,
    tagLine: ad.tagLine, priceOrCountdown: ad.priceOrCountdown,
    frameCount: 4,
    frames: Array.from({ length: 4 }, (_, f) => rectFor(f * 512, i * 128, 512, 128)),
    isVertical: false, isHologram: false,
  }));
  const hologramAds = Array.from({ length: 8 }, (_, i): MediaAdMetadata => {
    const ad = AD_DEFINITIONS[i % AD_DEFINITIONS.length]!;
    return {
      id: `${ad.id}-holo-${i}`, category: ad.category, brandName: ad.brandName,
      tagLine: ad.tagLine, priceOrCountdown: ad.priceOrCountdown,
      frameCount: 1, frames: [rectFor(i * 256, 1792, 256, 256)],
      isVertical: false, isHologram: true,
    };
  });
  return { horizontalAds, hologramAds, allAds: [...horizontalAds, ...hologramAds], width: MEDIA_ATLAS_WIDTH, height: MEDIA_ATLAS_HEIGHT };
}

export const MEDIA_TILE_COUNT = 48;

/** Initializes canvas dimensions and scales context when size is not 2048. */
export function initializeMediaCanvasContext(
  canvas: SignMediaCanvas,
  size: SignMediaAtlasSize,
): SignMediaContext {
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d') as SignMediaContext | null;
  if (ctx === null) throw new Error('SKYRIVER_SIGN_MEDIA_ATLAS_NO_2D_CONTEXT');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (size !== 2048) {
    const scale = size / 2048;
    ctx.scale(scale, scale);
  }
  return ctx;
}

/** Draws one tile out of 48 tiles. */
export function drawMediaTile(ctx: SignMediaContext, tileIndex: number): void {
  if (tileIndex < 40) {
    const adIndex = Math.floor(tileIndex / 4);
    const frameIndex = tileIndex % 4;
    drawCampaignFrame(
      ctx,
      AD_DEFINITIONS[adIndex]!,
      frameIndex * 512,
      adIndex * 128,
      512,
      128,
      frameIndex,
    );
  } else if (tileIndex < 48) {
    const holoIndex = tileIndex - 40;
    drawCampaignHologram(
      ctx,
      AD_DEFINITIONS[holoIndex % AD_DEFINITIONS.length]!,
      holoIndex * 256,
      1792,
      256,
      256,
      holoIndex,
    );
  }
}

/** Paint all 48 ad frames in the browser or worker. */
export function paintSignMediaAtlas(canvas: SignMediaCanvas, size: SignMediaAtlasSize = 2048): void {
  const timeline = getFrameTimeline();
  const enabled = timeline.isEnabled();
  const startMs = enabled ? performance.now() : 0;
  const ctx = initializeMediaCanvasContext(canvas, size);
  for (let tile = 0; tile < MEDIA_TILE_COUNT; tile += 1) {
    drawMediaTile(ctx, tile);
  }
  if (enabled) {
    const endMs = performance.now();
    timeline.recordEvent('signMedia:paintSignMediaAtlas', startMs, endMs, { size });
  }
}

function scheduleYield(callback: () => void): () => void {
  if (typeof requestIdleCallback === 'function') {
    const handle = requestIdleCallback(() => callback(), { timeout: 16 });
    return () => cancelIdleCallback(handle);
  }
  const timer = setTimeout(callback, 0);
  return () => clearTimeout(timer);
}

function paintSignMediaAtlasIncremental(
  size: SignMediaAtlasSize,
): { promise: Promise<HTMLCanvasElement>; cancel: () => void } {
  let cancelScheduled: (() => void) | null = null;
  let isCancelled = false;
  let rejectPromise: ((reason: unknown) => void) | null = null;
  let canvas: HTMLCanvasElement | null = null;

  const cancel = (): void => {
    if (isCancelled) return;
    isCancelled = true;
    if (cancelScheduled !== null) {
      cancelScheduled();
      cancelScheduled = null;
    }
    if (canvas !== null) {
      canvas.width = 0;
      canvas.height = 0;
      canvas = null;
    }
    if (rejectPromise !== null) {
      const reject = rejectPromise;
      rejectPromise = null;
      reject(new Error('SKYRIVER_SIGN_MEDIA_PREPARATION_CANCELLED'));
    }
  };

  const promise = new Promise<HTMLCanvasElement>((resolve, reject) => {
    rejectPromise = reject;
    if (isCancelled) {
      reject(new Error('SKYRIVER_SIGN_MEDIA_PREPARATION_CANCELLED'));
      return;
    }

    canvas = document.createElement('canvas');
    let ctx: SignMediaContext;
    try {
      ctx = initializeMediaCanvasContext(canvas, size);
    } catch (err) {
      if (canvas !== null) {
        canvas.width = 0;
        canvas.height = 0;
        canvas = null;
      }
      reject(err);
      return;
    }

    let tile = 0;

    const step = (): void => {
      if (isCancelled) {
        if (canvas !== null) {
          canvas.width = 0;
          canvas.height = 0;
          canvas = null;
        }
        reject(new Error('SKYRIVER_SIGN_MEDIA_PREPARATION_CANCELLED'));
        return;
      }

      try {
        const timeline = getFrameTimeline();
        const enabled = timeline.isEnabled();
        const startMs = enabled ? performance.now() : 0;
        drawMediaTile(ctx, tile);
        if (enabled) {
          const endMs = performance.now();
          timeline.recordEvent('signMedia:drawMediaTile', startMs, endMs, { tile, size, incremental: true });
        }
        tile += 1;
        if (tile < MEDIA_TILE_COUNT) {
          cancelScheduled = scheduleYield(step);
        } else {
          const completedCanvas = canvas;
          canvas = null;
          rejectPromise = null;
          resolve(completedCanvas!);
        }
      } catch (err) {
        if (canvas !== null) {
          canvas.width = 0;
          canvas.height = 0;
          canvas = null;
        }
        reject(err);
      }
    };

    cancelScheduled = scheduleYield(step);
  });

  promise.catch(() => {});

  return { promise, cancel };
}

function prepareMediaInWorker(
  size: SignMediaAtlasSize,
): { promise: Promise<HTMLCanvasElement>; cancel: () => void } {
  let worker: Worker | null = null;
  let isCancelled = false;
  let rejectPromise: ((reason: unknown) => void) | null = null;

  const cleanup = (): void => {
    if (worker !== null) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
      worker = null;
    }
  };

  const cancel = (): void => {
    if (isCancelled) return;
    isCancelled = true;
    cleanup();
    if (rejectPromise !== null) {
      const reject = rejectPromise;
      rejectPromise = null;
      reject(new Error('SKYRIVER_SIGN_MEDIA_PREPARATION_CANCELLED'));
    }
  };

  const promise = new Promise<HTMLCanvasElement>((resolve, reject) => {
    rejectPromise = reject;
    if (isCancelled) {
      reject(new Error('SKYRIVER_SIGN_MEDIA_PREPARATION_CANCELLED'));
      return;
    }

    if (
      typeof Worker === 'undefined'
      || typeof OffscreenCanvas === 'undefined'
      || typeof ImageBitmap === 'undefined'
    ) {
      reject(new Error('SKYRIVER_SIGN_MEDIA_NO_WORKER_SUPPORT'));
      return;
    }

    try {
      worker = new Worker(new URL('./signMediaWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<unknown>): void => {
        let bitmap: ImageBitmap | null = null;
        try {
          if (isCancelled) {
            throw new Error('SKYRIVER_SIGN_MEDIA_PREPARATION_CANCELLED');
          }
          const data = event.data;
          if (data === null || typeof data !== 'object') {
            throw new Error('SKYRIVER_SIGN_MEDIA_WORKER_MESSAGE');
          }
          if (!('status' in data) || data.status !== 'success') {
            throw new Error('SKYRIVER_SIGN_MEDIA_WORKER_STATUS');
          }
          if (!('type' in data) || data.type !== 'media') {
            throw new Error('SKYRIVER_SIGN_MEDIA_WORKER_TYPE');
          }
          if (!('bitmap' in data) || !(data.bitmap instanceof ImageBitmap)) {
            throw new Error('SKYRIVER_SIGN_MEDIA_WORKER_BITMAP');
          }
          bitmap = data.bitmap;
          if (bitmap.width !== size || bitmap.height !== size) {
            throw new Error('SKYRIVER_SIGN_MEDIA_WORKER_DIMENSIONS');
          }
          const diagnostic = getFrameTimeline();
          const copyStart = diagnostic.isEnabled() ? performance.now() : 0;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (ctx === null) throw new Error('SKYRIVER_SIGN_MEDIA_ATLAS_NO_2D_CONTEXT');
          ctx.drawImage(bitmap, 0, 0);
          if (diagnostic.isEnabled()) diagnostic.recordEvent('signMedia:bitmap-copy', copyStart, performance.now(), { size });
          rejectPromise = null;
          resolve(canvas);
        } catch (err) {
          reject(err);
        } finally {
          try {
            bitmap?.close();
          } finally {
            cleanup();
          }
        }
      };

      const fail = (): void => {
        cleanup();
        reject(new Error('SKYRIVER_SIGN_MEDIA_WORKER_FAILED'));
      };

      worker.onerror = fail;
      worker.onmessageerror = fail;
      const request: SignMediaWorkerRequest = { type: 'media', size };
      worker.postMessage(request);
    } catch (err) {
      cleanup();
      reject(err);
    }
  });

  promise.catch(() => {});

  return { promise, cancel };
}

function prepareMediaCanvasAsync(
  size: SignMediaAtlasSize,
): { promise: Promise<HTMLCanvasElement>; cancel: () => void } {
  let activeCancel: (() => void) | null = null;
  let isCancelled = false;
  let rejectPromise: ((reason: unknown) => void) | null = null;

  const cancel = (): void => {
    if (isCancelled) return;
    isCancelled = true;
    if (activeCancel !== null) {
      activeCancel();
      activeCancel = null;
    }
    if (rejectPromise !== null) {
      const reject = rejectPromise;
      rejectPromise = null;
      reject(new Error('SKYRIVER_SIGN_MEDIA_PREPARATION_CANCELLED'));
    }
  };

  const promise = new Promise<HTMLCanvasElement>((resolve, reject) => {
    rejectPromise = reject;
    if (isCancelled) {
      reject(new Error('SKYRIVER_SIGN_MEDIA_PREPARATION_CANCELLED'));
      return;
    }

    const workerJob = prepareMediaInWorker(size);
    activeCancel = workerJob.cancel;

    workerJob.promise
      .then((canvas) => {
        if (isCancelled) {
          canvas.width = 0;
          canvas.height = 0;
          reject(new Error('SKYRIVER_SIGN_MEDIA_PREPARATION_CANCELLED'));
        } else {
          rejectPromise = null;
          resolve(canvas);
        }
      })
      .catch(() => {
        if (isCancelled) {
          reject(new Error('SKYRIVER_SIGN_MEDIA_PREPARATION_CANCELLED'));
          return;
        }
        const fallbackJob = paintSignMediaAtlasIncremental(size);
        activeCancel = fallbackJob.cancel;
        fallbackJob.promise
          .then((canvas) => {
            if (isCancelled) {
              canvas.width = 0;
              canvas.height = 0;
              reject(new Error('SKYRIVER_SIGN_MEDIA_PREPARATION_CANCELLED'));
            } else {
              rejectPromise = null;
              resolve(canvas);
            }
          })
          .catch((err) => {
            if (isCancelled) {
              reject(new Error('SKYRIVER_SIGN_MEDIA_PREPARATION_CANCELLED'));
            } else {
              reject(err);
            }
          });
      });
  });

  promise.catch(() => {});

  return { promise, cancel };
}

interface SignMediaPendingJob {
  promise: Promise<HTMLCanvasElement>;
  cancel: () => void;
}

interface SignMediaCacheEntry {
  canvas: HTMLCanvasElement | null;
  readonly leases: Set<object>;
  pending: SignMediaPendingJob | null;
  bootPreparation: Promise<void> | null;
}

const mediaCaches: Record<SignMediaAtlasSize, SignMediaCacheEntry> = {
  1024: { canvas: null, leases: new Set(), pending: null, bootPreparation: null },
  2048: { canvas: null, leases: new Set(), pending: null, bootPreparation: null },
};

const pendingRequesters: Record<SignMediaAtlasSize, Set<object>> = {
  1024: new Set(),
  2048: new Set(),
};

let bootHoldToken: { size: SignMediaAtlasSize; token: object } | null = null;
let bootSizePreference: SignMediaAtlasSize = 2048;

function releaseBootHoldIfDifferent(size: SignMediaAtlasSize): void {
  if (bootHoldToken !== null && bootHoldToken.size !== size) {
    const oldHold = bootHoldToken;
    bootHoldToken = null;
    releaseLease(oldHold.size, oldHold.token);
  }
}

function establishBootHold(size: SignMediaAtlasSize): void {
  if (bootSizePreference !== size) {
    checkCleanup(size);
    return;
  }
  releaseBootHoldIfDifferent(size);
  if (bootHoldToken === null) {
    const token = {};
    bootHoldToken = { size, token };
    acquireLease(size, token);
  }
}

export function configureInitialSignMediaSize(size: SignMediaAtlasSize): void {
  bootSizePreference = size;
  releaseBootHoldIfDifferent(size);
}

function checkCleanup(size: SignMediaAtlasSize): void {
  const entry = mediaCaches[size];
  if (entry.leases.size === 0 && pendingRequesters[size].size === 0) {
    if (entry.pending !== null) {
      const job = entry.pending;
      entry.pending = null;
      job.cancel();
    }
    if (entry.canvas !== null) {
      const canvas = entry.canvas;
      entry.canvas = null;
      canvas.width = 0;
      canvas.height = 0;
    }
    entry.bootPreparation = null;
  }
}

function acquireLease(size: SignMediaAtlasSize, token: object): void {
  mediaCaches[size].leases.add(token);
}

function releaseLease(size: SignMediaAtlasSize, token: object): void {
  mediaCaches[size].leases.delete(token);
  checkCleanup(size);
}

async function acquireCanvasAsync(size: SignMediaAtlasSize): Promise<HTMLCanvasElement> {
  const entry = mediaCaches[size];
  if (entry.canvas !== null) {
    return entry.canvas;
  }
  if (entry.pending !== null) {
    return entry.pending.promise;
  }
  const job = prepareMediaCanvasAsync(size);
  entry.pending = job;
  job.promise
    .then((canvas) => {
      if (entry.pending === job) {
        entry.canvas = canvas;
        entry.pending = null;
      } else {
        canvas.width = 0;
        canvas.height = 0;
      }
    })
    .catch(() => {
      if (entry.pending === job) {
        entry.pending = null;
        checkCleanup(size);
      }
    });
  return job.promise;
}

/** Prepare the atlas while the city cache loads. */
export function prepareSignMediaAtlas(size: SignMediaAtlasSize = 2048): Promise<void> {
  bootSizePreference = size;
  releaseBootHoldIfDifferent(size);
  const entry = mediaCaches[size];
  if (entry.canvas !== null && entry.canvas.width > 0 && entry.canvas.height > 0) {
    return entry.bootPreparation ?? Promise.resolve();
  }
  if (entry.bootPreparation !== null) {
    return entry.bootPreparation;
  }

  if (
    typeof Worker === 'undefined'
    || typeof OffscreenCanvas === 'undefined'
    || typeof ImageBitmap === 'undefined'
  ) {
    const canvas = document.createElement('canvas');
    paintSignMediaAtlas(canvas, size);
    entry.canvas = canvas;
    establishBootHold(size);
    const completed = Promise.resolve();
    entry.bootPreparation = completed;
    return completed;
  }

  const preparation = new Promise<void>((resolve, reject) => {
    let worker: Worker | null = null;
    const cleanup = (): void => {
      if (worker === null) return;
      worker.onmessage = null;
      worker.onerror = null;
      worker.onmessageerror = null;
      worker.terminate();
      worker = null;
    };
    const fail = (): void => {
      cleanup();
      reject(new Error('SKYRIVER_SIGN_MEDIA_WORKER_FAILED'));
    };

    try {
      worker = new Worker(new URL('./signMediaWorker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<unknown>): void => {
        let bitmap: ImageBitmap | null = null;
        let signBitmap: ImageBitmap | null = null;
        try {
          const data = event.data;
          if (data === null || typeof data !== 'object') {
            throw new Error('SKYRIVER_SIGN_MEDIA_WORKER_MESSAGE');
          }
          if (
            !('status' in data)
            || data.status !== 'success'
            || !('type' in data)
            || data.type !== 'boot'
            || !('bitmap' in data)
            || !(data.bitmap instanceof ImageBitmap)
            || !('signBitmap' in data)
            || !(data.signBitmap instanceof ImageBitmap)
            || data.bitmap.width !== size
            || data.bitmap.height !== size
            || data.signBitmap.width !== SIGN_ATLAS_WIDTH
            || data.signBitmap.height !== SIGN_ATLAS_HEIGHT
          ) {
            throw new Error('SKYRIVER_SIGN_MEDIA_WORKER_IMAGE');
          }
          bitmap = data.bitmap;
          signBitmap = data.signBitmap;
          installSignAtlasBitmap(signBitmap);

          if (entry.canvas === null) {
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            if (ctx === null) throw new Error('SKYRIVER_SIGN_MEDIA_ATLAS_NO_2D_CONTEXT');
            ctx.drawImage(bitmap, 0, 0);
            entry.canvas = canvas;
          }
          establishBootHold(size);
          resolve();
        } catch (error: unknown) {
          reject(error);
        } finally {
          try {
            bitmap?.close();
          } finally {
            try {
              signBitmap?.close();
            } finally {
              cleanup();
            }
          }
        }
      };
      worker.onerror = fail;
      worker.onmessageerror = fail;
      const request: SignMediaWorkerRequest = { type: 'boot', size };
      worker.postMessage(request);
    } catch {
      fail();
    }
  }).catch(() => {
    // Boot fallback paints fully before first frame.
    if (entry.canvas === null) {
      const canvas = document.createElement('canvas');
      paintSignMediaAtlas(canvas, size);
      entry.canvas = canvas;
    }
    establishBootHold(size);
  });

  entry.bootPreparation = preparation;
  return preparation;
}

function getInitialCanvas(size: SignMediaAtlasSize): HTMLCanvasElement {
  const entry = mediaCaches[size];
  if (entry.canvas !== null) {
    return entry.canvas;
  }
  const canvas = document.createElement('canvas');
  paintSignMediaAtlas(canvas, size);
  entry.canvas = canvas;
  return canvas;
}

/** Create one material-owned texture from the cached procedural frames. */
export function createSignMediaAtlas(size: SignMediaAtlasSize = bootSizePreference): SignMediaAtlas {
  let currentSize: SignMediaAtlasSize = size;
  const canvas = getInitialCanvas(currentSize);
  let currentLeaseToken: object | null = {};
  acquireLease(currentSize, currentLeaseToken);

  // Initial material creation claims any boot preparation hold.
  if (bootHoldToken !== null) {
    const hold = bootHoldToken;
    bootHoldToken = null;
    releaseLease(hold.size, hold.token);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'skyriver.signMediaAtlas';
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  const timeline = getFrameTimeline();
  if (timeline.isEnabled()) {
    const uploadNowMs = performance.now();
    timeline.recordEvent('signMedia:upload-request', uploadNowMs, uploadNowMs, { size: currentSize });
  }

  const layout = deriveSignMediaLayout();

  return {
    ...layout,
    texture,
    get width(): number {
      return currentSize;
    },
    get height(): number {
      return currentSize;
    },
    prepareResolution(nextSize: SignMediaAtlasSize, signal?: AbortSignal): Promise<SignMediaResolutionHandle> {
      if (signal?.aborted) {
        return Promise.reject(new Error('SKYRIVER_SIGN_MEDIA_PREPARATION_ABORTED'));
      }

      if (nextSize === currentSize) {
        return Promise.resolve({
          commit(): void {},
          dispose(): void {},
        });
      }

      return new Promise<SignMediaResolutionHandle>((resolve, reject) => {
        let settled = false;
        const reqToken = {};
        pendingRequesters[nextSize].add(reqToken);

        let preparedLeaseToken: object | null = null;
        let onAbort: (() => void) | null = null;

        const cleanupRequester = (): void => {
          if (onAbort !== null && signal !== undefined) {
            signal.removeEventListener('abort', onAbort);
            onAbort = null;
          }
          pendingRequesters[nextSize].delete(reqToken);
          if (preparedLeaseToken === null) {
            checkCleanup(nextSize);
          }
        };

        if (signal !== undefined) {
          onAbort = (): void => {
            if (settled) return;
            settled = true;
            cleanupRequester();
            reject(new Error('SKYRIVER_SIGN_MEDIA_PREPARATION_ABORTED'));
          };
          signal.addEventListener('abort', onAbort, { once: true });
        }

        acquireCanvasAsync(nextSize)
          .then((preparedCanvas) => {
            if (settled) {
              return;
            }
            if (preparedCanvas.width === 0 || preparedCanvas.height === 0) {
              settled = true;
              cleanupRequester();
              reject(new Error('SKYRIVER_SIGN_MEDIA_ZERO_SIZE_CANVAS'));
              return;
            }

            preparedLeaseToken = {};
            acquireLease(nextSize, preparedLeaseToken);
            settled = true;
            cleanupRequester();

            let committed = false;
            let disposed = false;
            const token = preparedLeaseToken;

            resolve({
              commit(): void {
                if (committed || disposed) return;
                committed = true;

                const oldSize = currentSize;
                const oldToken = currentLeaseToken;
                currentSize = nextSize;
                currentLeaseToken = token;

                if (oldToken !== null) {
                  releaseLease(oldSize, oldToken);
                }

                texture.dispose();
                texture.image = preparedCanvas;
                texture.needsUpdate = true;
                const timeline = getFrameTimeline();
                if (timeline.isEnabled()) {
                  const uploadNowMs = performance.now();
                  timeline.recordEvent('signMedia:upload-request', uploadNowMs, uploadNowMs, { size: nextSize });
                }
              },
              dispose(): void {
                if (committed || disposed) return;
                disposed = true;
                releaseLease(nextSize, token);
              },
            });
          })
          .catch((err) => {
            if (settled) return;
            settled = true;
            cleanupRequester();
            reject(err);
          });
      });
    },
    dispose(): void {
      if (currentLeaseToken !== null) {
        const token = currentLeaseToken;
        currentLeaseToken = null;
        releaseLease(currentSize, token);
      }
      texture.dispose();
    },
  };
}
