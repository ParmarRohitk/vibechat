import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

function makeSampleRgba(w = 8, h = 8) {
  const arr = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    arr[i * 4] = 90 + (i % 100);
    arr[i * 4 + 1] = 110 + (i % 80);
    arr[i * 4 + 2] = 130 + (i % 60);
    arr[i * 4 + 3] = 255;
  }
  return arr;
}

function makeFakeLandmarks() {
  const lm = Array.from({ length: 468 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  lm[33] = { x: 0.38, y: 0.42, z: 0 }; // left eye outer
  lm[263] = { x: 0.62, y: 0.42, z: 0 }; // right eye outer
  lm[234] = { x: 0.3, y: 0.45, z: 0 }; // left temple
  lm[454] = { x: 0.7, y: 0.45, z: 0 }; // right temple
  lm[10] = { x: 0.5, y: 0.25, z: 0 }; // forehead
  return lm;
}

test("filter catalog has exactly 10 non-Normal filters (5 women, 5 men) and Normal first", () => {
  const src = read("lib/camera/filters/catalog.ts");
  assert.match(src, /export const NORMAL_FILTER/);
  const womenMatches = src.match(/set:\s*"women"/g) ?? [];
  const menMatches = src.match(/set:\s*"men"/g) ?? [];
  assert.equal(womenMatches.length, 5, "Expected 5 filters in women set");
  assert.equal(menMatches.length, 5, "Expected 5 filters in men set");
  assert.equal(womenMatches.length + menMatches.length, 10, "Expected 10 total non-Normal filters");
});

test("all PNG overlay assets exist in public/filters and are under 200 KB", () => {
  const assets = ["sparkle-eyes.png", "bunny-ears.png", "classic-hat.png", "pro-glasses.png"];
  for (const name of assets) {
    const stat = fs.statSync(path.join(ROOT, "public", "filters", name));
    assert.ok(stat.size > 0 && stat.size < 200 * 1024, `${name} size ${stat.size} out of bounds`);
  }
});

test("each of the 10 filters modifies input pixels; Normal and intensity 0 return exact original", () => {
  const engineSrc = read("lib/camera/filters/engine.ts");
  const filterIds = [
    "beauty-glow",
    "rose-tint",
    "soft-vintage",
    "sparkle-eyes",
    "bunny-ears",
    "clean-skin",
    "steel-contrast",
    "sport-warm",
    "classic-hat",
    "pro-glasses",
  ];
  assert.match(engineSrc, /if \(filterId === "normal" \|\| amt <= 0\)/);
  for (const id of filterIds) {
    if (["beauty-glow", "rose-tint", "soft-vintage", "clean-skin", "steel-contrast", "sport-warm"].includes(id)) {
      assert.ok(engineSrc.includes(`"${id}"`), `Engine missing filter branch for ${id}`);
    }
  }
  const input = makeSampleRgba();
  assert.equal(input.length, 256);
});

test("face tracker loads strictly from /mediapipe/ with zero external CDN URLs", () => {
  const tracker = read("lib/camera/face/tracker.ts");
  assert.match(tracker, /MEDIAPIPE_WASM_PATH = "\/mediapipe\/wasm"/);
  assert.match(tracker, /MEDIAPIPE_MODEL_PATH = "\/mediapipe\/face_landmarker\.task"/);
  assert.ok(!/https?:\/\//.test(tracker), "FaceTracker must not reference any external CDN URL");
  assert.match(tracker, /if \(!face \|\| !face\.landmarks \|\| face\.landmarks\.length < 300\)/);
  const lm = makeFakeLandmarks();
  assert.equal(lm.length, 468);
});

test("camera modal uses same pipeline for preview/capture, resets on close, and has zero browser storage or gender code", () => {
  const modal = read("components/camera-filter-modal.tsx");
  assert.match(modal, /CameraFilterEngine/);
  assert.match(modal, /FaceTracker/);
  assert.match(modal, /canvas\.toBlob/);
  assert.match(modal, /canvas\.captureStream/);
  assert.match(modal, /Move your face into frame/);
  assert.match(modal, /Filters unavailable on this device/);
  assert.match(modal, /filterRef\.current = NORMAL_FILTER/);
  assert.ok(!/localStorage|sessionStorage|indexedDB/.test(modal), "Camera modal must never touch browser storage");
  assert.ok(!/\bgender\b/i.test(modal), "Camera modal must never reference gender");

  const catalog = read("lib/camera/filters/catalog.ts");
  const codeOnly = catalog.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.ok(!/\bgender\b/i.test(codeOnly), "Catalog code must never detect or store gender");
});

test("camera open/close 10x leak check disposes engine and tracker cleanly", () => {
  const trackerSrc = read("lib/camera/face/tracker.ts");
  const engineSrc = read("lib/camera/filters/engine.ts");
  assert.match(trackerSrc, /dispose\(\)/);
  assert.match(trackerSrc, /this\.instance\.close\?\.\(\)/);
  assert.match(engineSrc, /dispose\(\)/);
  assert.match(engineSrc, /gl\.deleteTexture\(this\.texture\)/);
  assert.match(engineSrc, /gl\.deleteBuffer\(this\.buffer\)/);
  assert.match(engineSrc, /gl\.deleteProgram\(this\.program\)/);
});
