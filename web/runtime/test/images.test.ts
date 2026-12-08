import assert from "node:assert/strict";
import { test } from "node:test";
import { prepareImage } from "../src/images.ts";

test("preparation bounds dimensions, produces JPEG and closes the bitmap", async () => {
  let closed = false, size: number[] = [], fill = "";
  (globalThis as any).createImageBitmap = async () => ({ width: 4000, height: 2000, close: () => { closed = true; } });
  (globalThis as any).OffscreenCanvas = class {
    constructor(w: number, h: number) { size = [w, h]; }
    getContext() { return { set fillStyle(x: string) { fill = x; }, fillRect() {}, drawImage() {} }; }
    async convertToBlob() { return new Blob(["jpeg"], { type: "image/jpeg" }); }
  };
  const image = await prepareImage(new Blob(["x"], { type: "image/png" }));
  assert.deepEqual(size, [1568, 784]); assert.equal(fill, "#fff"); assert.equal(closed, true);
  assert.deepEqual(image, { mimeType: "image/jpeg", data: "anBlZw==" });
  await assert.rejects(prepareImage(new Blob(["x"], { type: "image/svg+xml" })), (e: any) => e.code === "image_rejected");
});
