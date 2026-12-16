/** Réduction des photos avant l'envoi: une photo d'appareil fait souvent 3 à 8 Mo, la limite est de 5 Mo. */
export const MAX_SIDE = 2000;
export const JPEG_QUALITY = 0.85;

/**
 * Réduit la photo à 2000 px au plus sur le grand côté (jamais agrandie), en JPEG, orientation EXIF appliquée.
 * Une image déjà petite et légère est rendue telle quelle. En cas d'échec (pas de canvas, image illisible),
 * ou si le résultat n'est pas plus léger, rend le fichier d'origine: les contrôles habituels s'appliquent alors.
 * shortcut: un seul passage à qualité fixe; si le JPEG reste au-dessus de 5 Mo, le message « trop lourde » s'affiche.
 */
export async function shrinkPhoto(file: File, maxBytes: number): Promise<File> {
  let bmp: ImageBitmap | undefined;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size <= maxBytes) return file;
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.fillStyle = '#fff'; // un PNG transparent devient blanc, pas noir
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bmp, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', JPEG_QUALITY));
    if (!blob || blob.type !== 'image/jpeg' || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg', lastModified: file.lastModified });
  } catch {
    return file;
  } finally {
    bmp?.close();
  }
}
