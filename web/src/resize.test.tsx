import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shrinkPhoto, JPEG_QUALITY, MAX_SIDE } from './resize';
import { MB, big, drawn, quality, setOutSize, stubBrowser } from './resize-support';
const MAX_BYTES = 5 * 1024 * 1024;

beforeEach(() => setOutSize(800 * 1024));
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('shrinkPhoto', () => {
  it('réduit une photo de 4000x3000 et 6 Mo à 2000 px de large, JPEG 0,85, et libère le bitmap', async () => {
    const close = stubBrowser(4000, 3000);
    const out = await shrinkPhoto(big(6, 'IMG_1.jpg'), MAX_BYTES);
    expect(drawn).toEqual({ w: MAX_SIDE, h: 1500 });
    expect(quality).toBe(0.85); // valeur écrite en dur: changer la qualité doit être un choix explicite
    expect(JPEG_QUALITY).toBe(0.85);
    expect(out.type).toBe('image/jpeg');
    expect(out.name).toBe('IMG_1.jpg');
    expect(out.size).toBeLessThan(MAX_BYTES);
    expect(close).toHaveBeenCalled();
  });

  it('demande l\'orientation EXIF', async () => {
    stubBrowser(3000, 4000);
    await shrinkPhoto(big(6), MAX_BYTES);
    expect(vi.mocked(createImageBitmap).mock.calls[0][1]).toMatchObject({ imageOrientation: 'from-image' });
    expect(drawn).toEqual({ w: 1500, h: MAX_SIDE });
  });

  it('ne touche pas une image petite et légère (pas d\'agrandissement, pas de recompression)', async () => {
    stubBrowser(1200, 800);
    const f = big(1);
    expect(await shrinkPhoto(f, MAX_BYTES)).toBe(f);
  });

  it('réduit une image petite mais trop lourde sans l\'agrandir', async () => {
    stubBrowser(1200, 800);
    await shrinkPhoto(big(6, 'a.png', 'image/png'), MAX_BYTES);
    expect(drawn).toEqual({ w: 1200, h: 800 });
  });

  it('un PNG devient un JPEG nommé .jpg', async () => {
    stubBrowser(3000, 2000);
    const out = await shrinkPhoto(big(2, 'capture.png', 'image/png'), MAX_BYTES);
    expect(out.type).toBe('image/jpeg');
    expect(out.name).toBe('capture.jpg');
  });

  it('retombe sur le fichier d\'origine si l\'image est illisible, sans canvas, ou si le résultat est plus lourd', async () => {
    const f = big(6);
    vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new Error('corrompue'); }));
    expect(await shrinkPhoto(f, MAX_BYTES)).toBe(f);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    stubBrowser(4000, 3000);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(await shrinkPhoto(f, MAX_BYTES)).toBe(f);
    vi.restoreAllMocks();
    stubBrowser(4000, 3000);
    setOutSize(7 * MB);
    expect(await shrinkPhoto(f, MAX_BYTES)).toBe(f);
  });
});
