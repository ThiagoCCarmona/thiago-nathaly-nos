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
 * Computes a clamped 1:1 square source crop rectangle inside an image of size
 * `naturalWidth × naturalHeight` for a given `zoom` (1..3) and pan offsets (-1..1).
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

  const safeZoom = clamp(zoom, 1, 3);
  const safeOffsetX = clamp(offsetX, -1, 1);
  const safeOffsetY = clamp(offsetY, -1, 1);

  const baseSide = Math.min(naturalWidth, naturalHeight);
  const side = baseSide / safeZoom;
  const maxOffsetX = Math.max(0, (naturalWidth - side) / 2);
  const maxOffsetY = Math.max(0, (naturalHeight - side) / 2);

  const sx = clamp(
    maxOffsetX - safeOffsetX * maxOffsetX,
    0,
    Math.max(0, naturalWidth - side),
  );
  const sy = clamp(
    maxOffsetY - safeOffsetY * maxOffsetY,
    0,
    Math.max(0, naturalHeight - side),
  );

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
 * Crops an image file into a square (1:1) File via HTML Canvas (default 512x512).
 * `offsetX` and `offsetY` range from -1 to 1, shifting the image inside the frame.
 * Gracefully falls back to the original file when Canvas/object URLs are unavailable
 * (such as jsdom test environments without canvas support).
 */
export async function cropImageToSquareBlob(
  file: File,
  options: CropSquareOptions = {},
): Promise<File> {
  const size = Math.max(64, Math.round(options.size ?? 512));
  const zoom = clamp(options.zoom ?? 1, 1, 3);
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

    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, rect.sx, rect.sy, rect.side, rect.side, 0, 0, size, size);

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
