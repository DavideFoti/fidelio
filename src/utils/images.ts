import { MAX_IMAGE_BYTES } from '../domain/models/card';

export const acceptedImages = 'image/png,image/jpeg,image/webp';

export const MAX_IMAGE_PIXELS = 25_000_000;
const MAX_IMAGE_DIMENSION = 8192;

export async function readBlob(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsArrayBuffer(blob);
  });
}

export async function readText(blob: Blob): Promise<string> {
  return new TextDecoder('utf-8', { fatal: true }).decode(await readBlob(blob));
}

function imageDimensions(
  bytes: Uint8Array,
  type: string,
): [number, number] | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (type === 'image/png' && bytes.length >= 24) {
    return [view.getUint32(16), view.getUint32(20)];
  }
  if (type === 'image/jpeg') {
    // SOF markers precede the compressed scan. Read their dimensions without
    // allocating the image, including progressive JPEGs and EXIF metadata.
    let offset = 2;
    while (offset + 3 < bytes.length) {
      if (bytes[offset++] !== 0xff) return undefined;
      while (offset < bytes.length && bytes[offset] === 0xff) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length)
        return undefined;
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) return undefined;
      if (
        [
          0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd,
          0xce, 0xcf,
        ].includes(marker)
      ) {
        if (length < 7) return undefined;
        return [view.getUint16(offset + 5), view.getUint16(offset + 3)];
      }
      offset += length;
    }
  }
  if (type === 'image/webp' && bytes.length >= 30) {
    const kind = String.fromCharCode(...bytes.slice(12, 16));
    if (kind === 'VP8X') {
      return [
        1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16),
        1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16),
      ];
    }
    if (kind === 'VP8L' && bytes[20] === 0x2f) {
      const bits = view.getUint32(21, true);
      return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
    }
    if (
      kind === 'VP8 ' &&
      bytes[23] === 0x9d &&
      bytes[24] === 1 &&
      bytes[25] === 0x2a
    ) {
      return [
        view.getUint16(26, true) & 0x3fff,
        view.getUint16(28, true) & 0x3fff,
      ];
    }
  }
  return undefined;
}

export async function checkImageFile(
  file: File,
  maxBytes = MAX_IMAGE_BYTES,
): Promise<string> {
  if (
    !file.size ||
    file.size > maxBytes ||
    (file.type && !acceptedImages.split(',').includes(file.type))
  )
    throw new Error('imageInvalid');
  const bytes = new Uint8Array(await readBlob(file));
  const png =
    bytes.length >= 8 &&
    [137, 80, 78, 71, 13, 10, 26, 10].every(
      (byte, index) => bytes[index] === byte,
    );
  const jpeg =
    bytes.length >= 3 &&
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes[2] === 255;
  const webp =
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP';
  const type = png
    ? 'image/png'
    : jpeg
      ? 'image/jpeg'
      : webp
        ? 'image/webp'
        : undefined;
  if (!type || (file.type && type !== file.type))
    throw new Error('imageInvalid');
  const dimensions = imageDimensions(bytes, type);
  if (
    !dimensions ||
    dimensions.some(
      (dimension) => dimension <= 0 || dimension > MAX_IMAGE_DIMENSION,
    ) ||
    dimensions[0] * dimensions[1] > MAX_IMAGE_PIXELS
  )
    throw new Error('imageInvalid');
  return type;
}

export async function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  if (typeof image.decode === 'function') {
    image.src = url;
    await image.decode();
  } else {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('imageInvalid'));
      image.src = url;
    });
  }
  if (!image.naturalWidth || !image.naturalHeight)
    throw new Error('imageInvalid');
  return image;
}

export function releaseCanvas(canvas: HTMLCanvasElement): void {
  // WebKit can retain the backing store until explicitly resized.
  canvas.width = 1;
  canvas.height = 1;
}

export async function normalizeImage(file: File): Promise<string> {
  const type = await checkImageFile(file);
  const url = URL.createObjectURL(
    file.type ? file : new Blob([file], { type }),
  );
  const canvas = document.createElement('canvas');
  try {
    const image = await loadImage(url);
    const factor = Math.min(
      1,
      512 / Math.max(image.naturalWidth, image.naturalHeight),
    );
    canvas.width = Math.max(1, Math.round(image.naturalWidth * factor));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * factor));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('imageInvalid');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL('image/png');
    if (!isSafeImage(data)) throw new Error('imageInvalid');
    return data;
  } finally {
    releaseCanvas(canvas);
    URL.revokeObjectURL(url);
  }
}

const crcTable = Uint32Array.from({ length: 256 }, (_, initial) => {
  let crc = initial;
  for (let bit = 0; bit < 8; bit++)
    crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  return crc >>> 0;
});

function crc32(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0xffffffff;
  for (let index = start; index < end; index++)
    crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[index]) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}

export function isSafeImage(data: unknown): data is string {
  if (typeof data !== 'string' || data.length > MAX_IMAGE_BYTES * 1.4)
    return false;
  const match = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})(?![\s\S])/.exec(
    data,
  );
  if (!match) return false;
  try {
    const raw = atob(match[1]);
    if (
      raw.length > MAX_IMAGE_BYTES ||
      raw.length < 45 ||
      !raw.startsWith('\x89PNG\r\n\x1a\n')
    )
      return false;
    const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    if (view.getUint32(8) !== 13 || raw.slice(12, 16) !== 'IHDR') return false;
    const width = view.getUint32(16),
      height = view.getUint32(20);
    if (!width || width > 512 || !height || height > 512) return false;
    let offset = 8;
    let hasImageData = false;
    while (offset + 12 <= bytes.length) {
      const length = view.getUint32(offset);
      const end = offset + 8 + length;
      if (end + 4 > bytes.length) return false;
      const type = raw.slice(offset + 4, offset + 8);
      if (crc32(bytes, offset + 4, end) !== view.getUint32(end)) return false;
      if (type === 'IHDR' && offset !== 8) return false;
      if (type === 'IDAT') hasImageData = true;
      if (type === 'IEND')
        return hasImageData && length === 0 && end + 4 === bytes.length;
      offset = end + 4;
    }
  } catch {
    return false;
  }
  return false;
}
