import fs from 'fs';
import AppError from './AppError.js';

export const MAX_IMAGE_WIDTH = 8000;
export const MAX_IMAGE_HEIGHT = 8000;
export const MAX_IMAGE_PIXELS = 40_000_000; // 40 MP decompression-bomb limit

const ACTIVE_CONTENT_PATTERNS = [
  /<script\b/i,
  /<svg\b/i,
  /<!doctype\s+html/i,
  /<html\b/i,
  /<\?php/i,
  /javascript:/i,
];

const parsePngDimensions = (buf) => {
  // PNG signature (8) + IHDR length (4) + "IHDR" (4) + width (4) + height (4) = min 24 bytes
  if (buf.length < 24) return null;
  if (buf.toString('ascii', 12, 16) !== 'IHDR') return null;
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  // Confirm IEND chunk exists or payload is not just a 24-byte stub
  if (buf.length < 33) return null;
  return { width, height };
};

const parseJpegDimensions = (buf) => {
  if (buf.length < 12) return null;
  let offset = 2; // Skip SOI (FF D8)
  while (offset + 4 < buf.length) {
    if (buf[offset] !== 0xff) return null;
    while (offset < buf.length && buf[offset] === 0xff) offset++;
    if (offset >= buf.length) break;
    const marker = buf[offset++];

    // Standalone markers without length field
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      if (marker === 0xd9) break;
      continue;
    }

    if (offset + 2 > buf.length) return null;
    const segmentLength = buf.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buf.length) return null;

    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15 contain image height & width
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);

    if (isSof) {
      if (segmentLength < 7 || offset + 7 > buf.length) return null;
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      return { width, height };
    }

    offset += segmentLength;
  }
  return null;
};

const parseWebpDimensions = (buf) => {
  if (buf.length < 30) return null;
  const chunkType = buf.toString('ascii', 12, 16);

  if (chunkType === 'VP8X') {
    const width = 1 + buf.readUIntLE(24, 3);
    const height = 1 + buf.readUIntLE(27, 3);
    return { width, height };
  }
  if (chunkType === 'VP8 ') {
    // Lossy VP8 bitstream frame header starts at byte 20; 3-byte sync code 9D 01 2A at byte 23..25
    if (buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) return null;
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return { width, height };
  }
  if (chunkType === 'VP8L') {
    // Lossless VP8L signature byte 0x2f at byte 20; 14-bit width & height packed at bytes 21..24
    if (buf[20] !== 0x2f) return null;
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return { width, height };
  }
  return null;
};

const detectFormatFromMagicBytes = (buf) => {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;

  // Reject PE (MZ) and ELF executables explicitly
  if ((buf[0] === 0x4d && buf[1] === 0x5a) || (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46)) {
    return null;
  }

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { format: 'jpeg', mime: 'image/jpeg', ext: '.jpg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { format: 'png', mime: 'image/png', ext: '.png' };
  }

  // WEBP: "RIFF" + 4-byte size + "WEBP"
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return { format: 'webp', mime: 'image/webp', ext: '.webp' };
  }

  return null;
};

/**
 * Validates binary magic bytes, image dimensions/pixel bounds, and absence of active HTML/SVG/script
 * payloads on an uploaded file Buffer or local file path.
 */
export const validateImageBinary = async (file) => {
  if (!file) {
    throw new AppError('No image file provided.', 400);
  }

  const buf = file.buffer ? file.buffer : await fs.promises.readFile(file.path);
  if (!buf || buf.length < 12) {
    throw new AppError('Uploaded file is empty or corrupted.', 400);
  }

  // Scan leading and trailing slices for HTML/SVG/script polyglots
  const headText = buf.subarray(0, Math.min(buf.length, 4096)).toString('utf8');
  const tailText =
    buf.length > 4096 ? buf.subarray(Math.max(0, buf.length - 4096)).toString('utf8') : '';
  for (const pattern of ACTIVE_CONTENT_PATTERNS) {
    if (pattern.test(headText) || (tailText && pattern.test(tailText))) {
      throw new AppError('Uploaded file contains disallowed HTML, SVG, or script content.', 400);
    }
  }

  const detected = detectFormatFromMagicBytes(buf);
  if (!detected) {
    throw new AppError(
      'Invalid image signature. Only genuine JPEG, PNG, and WEBP images are permitted.',
      400
    );
  }

  let dims = null;
  if (detected.format === 'png') dims = parsePngDimensions(buf);
  else if (detected.format === 'jpeg') dims = parseJpegDimensions(buf);
  else if (detected.format === 'webp') dims = parseWebpDimensions(buf);

  if (!dims || !Number.isInteger(dims.width) || !Number.isInteger(dims.height) || dims.width <= 0 || dims.height <= 0) {
    throw new AppError('Malformed or unreadable image header. Please upload a valid JPEG, PNG, or WEBP image.', 400);
  }

  if (
    dims.width > MAX_IMAGE_WIDTH ||
    dims.height > MAX_IMAGE_HEIGHT ||
    dims.width * dims.height > MAX_IMAGE_PIXELS
  ) {
    throw new AppError(
      `Image dimensions (${dims.width}x${dims.height}) exceed maximum allowed size (${MAX_IMAGE_WIDTH}x${MAX_IMAGE_HEIGHT}, 40MP).`,
      400
    );
  }

  return { ...detected, width: dims.width, height: dims.height };
};
