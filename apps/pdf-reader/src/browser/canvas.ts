/**
 * The bit of @napi-rs/canvas the parser uses (createCanvas + encode), over
 * OffscreenCanvas, so figures.ts and thumbnail.ts run unchanged in a browser.
 */
type EncodableCanvas = OffscreenCanvas & {
  encode(format: "png" | "jpeg", quality?: number): Promise<Uint8Array>;
};

export function createCanvas(width: number, height: number): EncodableCanvas {
  const canvas = new OffscreenCanvas(width, height) as EncodableCanvas;
  canvas.encode = async (format, quality) => {
    const blob = await canvas.convertToBlob({
      type: `image/${format}`,
      quality: quality === undefined ? undefined : quality / 100,
    });
    return new Uint8Array(await blob.arrayBuffer());
  };
  return canvas;
}
