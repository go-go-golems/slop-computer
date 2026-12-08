import { fail } from "./util.ts";

/** Strip metadata and bound dimensions before an image leaves the page. */
export async function prepareImage(blob: Blob): Promise<{ mimeType: string; data: string }> {
  if (!(blob instanceof Blob) || !/^image\/(jpeg|png|webp|gif)$/.test(blob.type)) throw fail("image_rejected", "images are JPEG, PNG, WebP or GIF");
  const bmp = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, 1568 / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.drawImage(bmp, 0, 0, w, h);
    const jpeg = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
    const buf = new Uint8Array(await jpeg.arrayBuffer());
    let bin = "";
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return { mimeType: "image/jpeg", data: btoa(bin) };
  } finally { bmp.close(); }
}
