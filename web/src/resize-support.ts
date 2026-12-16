import { vi } from 'vitest';

export const MB = 1024 * 1024;
export const big = (mb: number, name = 'p.jpg', type = 'image/jpeg') => new File([new Uint8Array(mb * MB)], name, { type });

export let drawn: { w: number; h: number } | undefined;
export let quality: number | undefined;
export let outSize = 800 * 1024;
export function stubBrowser(w: number, h: number) {
  drawn = undefined;
  quality = undefined;
  const close = vi.fn();
  vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: w, height: h, close })));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    drawn = undefined;
    return { fillRect: vi.fn(), drawImage: vi.fn(() => { drawn = { w: this.width, h: this.height }; }), set fillStyle(_v: string) { /* noop */ } } as unknown as CanvasRenderingContext2D;
  } as never);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb: BlobCallback, _t?: string, q?: unknown) => {
    quality = q as number;
    cb(new Blob([new Uint8Array(outSize)], { type: 'image/jpeg' }));
  });
  return close;
}

export const setOutSize = (n: number) => { outSize = n; };
