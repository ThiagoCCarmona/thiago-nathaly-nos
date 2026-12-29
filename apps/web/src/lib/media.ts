export const MIN_AVATAR_ZOOM = 0.5;
export const MAX_AVATAR_ZOOM = 3;

export interface CropSquareOptions {
  size?: number;
  zoom?: number;
  offsetX?: number;
  offsetY?: number;
}

export interface SquareCropRect {
  sx: number;
  sy: number;
  side: number;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}

/**
 * Computes a 1:1 square viewport rectangle in image coordinates for a given
 * `zoom` (`0.5..3`) and pan offsets (`-1..1`).
 * - When `zoom >= 1`, the viewport stays strictly inside the image (zoom-in crop).
 * - When `zoom < 1`, `side` exceeds the image's shortest edge and `sx`/`sy`
 *   may be negative so the photo shrinks inside the square canvas cleanly.
 * Shared by both the HTML Canvas cropper and the live AvatarStudio preview.
 */
export function computeSquareCropRect(
  naturalWidth: number,
  naturalHeight: number,
  zoom: number = 1,
  offsetX: number = 0,
  offsetY: number = 0,
): SquareCropRect {
  if (
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    naturalWidth <= 0 ||
    naturalHeight <= 0
  ) {
    return { sx: 0, sy: 0, side: 0 };
  }

  const safeZoom = clamp(zoom, MIN_AVATAR_ZOOM, MAX_AVATAR_ZOOM);
  const safeOffsetX = clamp(offsetX, -1, 1);
  const safeOffsetY = clamp(offsetY, -1, 1);

  const baseSide = Math.min(naturalWidth, naturalHeight);
  const side = baseSide / safeZoom;
  const halfDiffX = (naturalWidth - side) / 2;
  const halfDiffY = (naturalHeight - side) / 2;

  const sx = halfDiffX - safeOffsetX * Math.abs(halfDiffX);
  const sy = halfDiffY - safeOffsetY * Math.abs(halfDiffY);

  return { sx, sy, side };
}

function resolveOutputFormat(inputMime: string): { mime: string; ext: string } {
  if (inputMime === 'image/png') {
    return { mime: 'image/png', ext: 'png' };
  }
  if (inputMime === 'image/webp') {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return { mime: 'image/jpeg', ext: 'jpg' };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Falha ao carregar imagem para recorte'));
    img.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob !== 'function') {
      resolve(null);
      return;
    }
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

/**
 * Crops/frames an image file into a square (1:1) File via HTML Canvas (default 512x512).
 * Supports both zooming in (`> 1`) and zooming out (`0.5..1`, filling exposed margin
 * with OLED canvas `#050507`). Uses strictly in-bounds source coordinates so Safari/WebKit
 * never throws IndexSizeError when zoomed out.
 */
export async function cropImageToSquareBlob(
  file: File,
  options: CropSquareOptions = {},
): Promise<File> {
  const size = Math.max(64, Math.round(options.size ?? 512));
  const zoom = clamp(options.zoom ?? 1, MIN_AVATAR_ZOOM, MAX_AVATAR_ZOOM);
  const offsetX = clamp(options.offsetX ?? 0, -1, 1);
  const offsetY = clamp(options.offsetY ?? 0, -1, 1);

  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function' ||
    typeof URL.revokeObjectURL !== 'function'
  ) {
    return file;
  }

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;

  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    return file;
  }

  if (!ctx) {
    return file;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const naturalWidth = img.naturalWidth || img.width;
    const naturalHeight = img.naturalHeight || img.height;
    const rect = computeSquareCropRect(
      naturalWidth,
      naturalHeight,
      zoom,
      offsetX,
      offsetY,
    );
    if (rect.side <= 0) {
      return file;
    }

    ctx.fillStyle = '#050507';
    ctx.fillRect(0, 0, size, size);

    const scale = size / rect.side;
    const dx = -rect.sx * scale;
    const dy = -rect.sy * scale;
    const dw = naturalWidth * scale;
    const dh = naturalHeight * scale;
    ctx.drawImage(img, 0, 0, naturalWidth, naturalHeight, dx, dy, dw, dh);

    const { mime, ext } = resolveOutputFormat(file.type);
    const blob = await canvasToBlob(canvas, mime, 0.9);
    if (!blob) {
      return file;
    }

    return new File([blob], `avatar-crop.${ext}`, {
      type: mime,
      lastModified: Date.now(),
    });
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
