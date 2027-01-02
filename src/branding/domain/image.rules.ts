import { ImageMimeType } from './branding';

/** The images a business uploads to its branding (logo and hero photo). */
export interface AcceptedImage {
  mimeType: ImageMimeType;
  data: Buffer;
}

export const MAX_IMAGE_BYTES = 200 * 1024;

const SIGNATURES: Record<ImageMimeType, (data: Buffer) => boolean> = {
  'image/png': (data) =>
    startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  'image/jpeg': (data) => startsWith(data, [0xff, 0xd8, 0xff]),
  'image/webp': (data) =>
    startsWith(data, ascii('RIFF')) && startsWith(data, ascii('WEBP'), 8),
};

function startsWith(data: Buffer, bytes: number[], offset = 0): boolean {
  return (
    data.length >= offset + bytes.length &&
    bytes.every((byte, i) => data[offset + i] === byte)
  );
}

function ascii(text: string): number[] {
  return [...Buffer.from(text, 'ascii')];
}

const isImageMimeType = (value: string): value is ImageMimeType =>
  Object.keys(SIGNATURES).includes(value);

/**
 * The image when it is a PNG, JPEG or WebP up to MAX_IMAGE_BYTES, or null. The
 * file content decides the type (magic bytes), and SVG is never accepted.
 */
export function acceptedImage(
  mimeType: string,
  data: Buffer,
): AcceptedImage | null {
  return isImageMimeType(mimeType) &&
    data.length > 0 &&
    data.length <= MAX_IMAGE_BYTES &&
    SIGNATURES[mimeType](data)
    ? { mimeType, data }
    : null;
}
