import * as THREE from "three";
import type { CanvasFactory, EpitaphContext } from "../../public/js/3d/epitaphs.js";
import { placeTombs } from "../../public/js/3d/layout.js";
import { createLightPool } from "../../public/js/3d/lights.js";
import { buildTombs } from "../../public/js/3d/tombs.js";
import type { RendererLike } from "../../public/js/3d/scene.js";

/** Records what the crypt asks the GPU to do, without any WebGL context. */
export interface FakeRenderer extends RendererLike {
  readonly sizes: Array<[number, number]>;
  renders: number;
  disposed: boolean;
}

export function fakeRenderer(): FakeRenderer {
  const renderer: FakeRenderer = {
    sizes: [],
    renders: 0,
    disposed: false,
    setPixelRatio: () => undefined,
    setSize: (width, height) => void renderer.sizes.push([width, height]),
    render: () => void (renderer.renders += 1),
    dispose: () => void (renderer.disposed = true),
  };
  return renderer;
}

/** Manual requestAnimationFrame: frames only run when the test calls `run`. */
export function manualFrames(): {
  requestFrame: (callback: FrameRequestCallback) => number;
  cancelFrame: (handle: number) => void;
  run: (time: number) => void;
  pending: () => number;
} {
  const queue = new Map<number, FrameRequestCallback>();
  let next = 1;
  return {
    requestFrame: (callback) => {
      queue.set(next, callback);
      return next++;
    },
    cancelFrame: (handle) => void queue.delete(handle),
    run: (time) => {
      const callbacks = [...queue.values()];
      queue.clear();
      for (const callback of callbacks) callback(time);
    },
    pending: () => queue.size,
  };
}

/** 2D canvas double for epitaphs: records every drawn line. */
export function fakeCanvasFactory(): { create: CanvasFactory; texts: string[] } {
  const texts: string[] = [];
  const ctx: EpitaphContext = {
    font: "",
    fillStyle: "",
    textAlign: "start",
    textBaseline: "alphabetic",
    shadowColor: "",
    shadowBlur: 0,
    clearRect: () => undefined,
    fillText: (text: string) => void texts.push(text),
  };
  return { create: () => ({ width: 0, height: 0, getContext: () => ctx }), texts };
}

/** A complete tomb field (fixed light pool, fake 2D canvas) for a list of files. */
export function tombField(files: ReadonlyArray<ReturnType<typeof steleOf>>, options: { canvas?: boolean } = {}) {
  const scene = new THREE.Scene();
  const pool = createLightPool(scene);
  const layout = placeTombs(files);
  const canvas = fakeCanvasFactory();
  const tombs = buildTombs(layout, {
    files: new Map(files.map((f) => [f.path, f])),
    pool,
    canvasFactory: options.canvas === false ? () => null : canvas.create,
  });
  scene.add(tombs.group);
  return { scene, pool, layout, tombs, texts: canvas.texts };
}

export const steleOf = (path: string, score: number, extra: Partial<{ daysInactive: number; maxCC: number; hasTest: boolean }> = {}) => ({
  path,
  score,
  daysInactive: 200,
  maxCC: 10,
  hasTest: false,
  ...extra,
});

export const tombState = (files: ReadonlyArray<ReturnType<typeof steleOf>>) => ({
  asOf: "2026-06-01T00:00:00.000Z",
  repository: "haunted",
  totalScore: 50,
  summary: { fileCount: files.length, untestedCount: files.filter((f) => !f.hasTest).length },
  files: [...files],
});
